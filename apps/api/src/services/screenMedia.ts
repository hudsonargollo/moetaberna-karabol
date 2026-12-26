import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, open, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';

/**
 * Pictures and videos staff upload for the screens. They live on disk (one
 * folder per venue); a screen item points at one through `imageUrl`, as
 * `/screen-items/<venue>/media/<file>`.
 *
 * A file arrives in chunks, each well under the proxy's body limit, into
 * `<file>.part`; the last chunk checks what it really is and publishes it.
 */

const MB = 1024 * 1024;
const TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
};
const MAX_IMAGE = 15 * MB;
const MAX_VIDEO = 200 * MB;
const MAX_VENUE = 2048 * MB;
export const MAX_CHUNK = 8 * MB;
const DAY = 24 * 60 * 60 * 1000;
const FILE = /^[0-9a-f-]{36}\.(jpg|png|webp|mp4|webm)$/;

const isVideoFile = (file: string) => /\.(mp4|webm)$/.test(file);
const venueDir = (venueId: string) => resolve(env.mediaDir, venueId.replace(/[^\w-]/g, ''));
const maxFor = (file: string) => (isVideoFile(file) ? MAX_VIDEO : MAX_IMAGE);

export const mediaPath = (venueId: string, file: string) => `/screen-items/${venueId}/media/${file}`;

/** The file a screen item's address names, if it is one of this venue's uploads. */
export function mediaFile(venueId: string, url: string | null | undefined): string | null {
  const prefix = mediaPath(venueId, '');
  if (!url?.startsWith(prefix)) return null;
  const file = url.slice(prefix.length);
  return FILE.test(file) ? file : null;
}

export const isUploadedVideo = (venueId: string, url: string | null | undefined) => {
  const file = mediaFile(venueId, url);
  return Boolean(file && isVideoFile(file));
};

export async function mediaExists(venueId: string, file: string): Promise<boolean> {
  return stat(join(venueDir(venueId), file)).then(() => true, () => false);
}

export const mediaRoot = (venueId: string) => venueDir(venueId);
export const isMediaName = (file: string) => FILE.test(file);

export class UploadError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
  }
}

/** Removes abandoned uploads and files no screen item points at, once a day old. */
async function sweep(venueId: string): Promise<number> {
  const dir = venueDir(venueId);
  const names = await readdir(dir).catch(() => [] as string[]);
  const items = await prisma.screenItem.findMany({
    where: { venueId, imageUrl: { startsWith: mediaPath(venueId, '') } },
    select: { imageUrl: true },
  });
  const used = new Set(items.map((i) => mediaFile(venueId, i.imageUrl)));
  let total = 0;
  for (const name of names) {
    const info = await stat(join(dir, name)).catch(() => null);
    if (!info) continue;
    if (!used.has(name) && Date.now() - info.mtimeMs > DAY) await unlink(join(dir, name)).catch(() => {});
    else total += info.size;
  }
  return total;
}

export async function startUpload(venueId: string, type: string, size: number): Promise<string> {
  const ext = TYPES[type];
  if (!ext) throw new UploadError('Sube una imagen (JPG, PNG, WebP) o un video (MP4, WebM).');
  const file = `${randomUUID()}.${ext}`;
  if (size > maxFor(file)) {
    throw new UploadError(`Ese archivo pesa demasiado (máximo ${maxFor(file) / MB} MB).`, 413);
  }
  await mkdir(venueDir(venueId), { recursive: true });
  if ((await sweep(venueId)) + size > MAX_VENUE) {
    throw new UploadError('No queda espacio para más archivos. Borra algunos de la lista.', 413);
  }
  await writeFile(join(venueDir(venueId), `${file}.part`), '');
  return file;
}

/** The first bytes must be what the extension says: nothing else gets served. */
async function looksRight(path: string, file: string): Promise<boolean> {
  const handle = await open(path, 'r');
  const head = Buffer.alloc(12);
  try {
    await handle.read(head, 0, 12, 0);
  } finally {
    await handle.close();
  }
  const ascii = head.toString('latin1');
  switch (file.split('.')[1]) {
    case 'jpg': return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    case 'png': return ascii.startsWith('\x89PNG\r\n\x1a\n');
    case 'webp': return ascii.startsWith('RIFF') && ascii.slice(8) === 'WEBP';
    case 'mp4': return ascii.slice(4, 8) === 'ftyp';
    default: return head.readUInt32BE(0) === 0x1a45dfa3;
  }
}

/** Appends one chunk. Returns the published address once the file is whole. */
export async function addChunk(venueId: string, file: string, offset: number, size: number, chunk: Buffer) {
  if (!FILE.test(file)) throw new UploadError('Archivo no válido', 404);
  const part = join(venueDir(venueId), `${file}.part`);
  const info = await stat(part).catch(() => null);
  if (!info) throw new UploadError('Esa subida ya no existe. Vuelve a elegir el archivo.', 404);
  const received = info.size + chunk.length;
  if (info.size !== offset) throw new UploadError('La subida se desordenó. Inténtalo otra vez.', 409);
  if (!chunk.length || received > size || size > maxFor(file)) throw new UploadError('La subida no cuadra.');
  await appendFile(part, chunk);
  if (received < size) return { received };
  if (!(await looksRight(part, file))) {
    await unlink(part).catch(() => {});
    throw new UploadError('Ese archivo no es una imagen o un video válido.');
  }
  await rename(part, join(venueDir(venueId), file));
  return { received, path: mediaPath(venueId, file) };
}

/** Deletes an upload once no item of the venue points at it any more. */
export async function dropIfUnused(venueId: string, url: string | null | undefined): Promise<void> {
  const file = mediaFile(venueId, url);
  if (!file) return;
  if (await prisma.screenItem.count({ where: { venueId, imageUrl: url! } })) return;
  await unlink(join(venueDir(venueId), file)).catch(() => {});
}

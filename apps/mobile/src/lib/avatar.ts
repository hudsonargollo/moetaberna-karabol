import { Platform } from 'react-native';
import { api } from './api';
import { authStore } from './authStore';

// The board prints a small tile, so the phone cuts the photo down to a square
// well before it gets here. 256px JPEG lands around 15-30 kb, and the api only
// accepts an avatar that fits inside its 100 kb JSON body limit.
const SIDE = 256;

// The deployed app is the phone's browser, so the picker is a DOM file input.
// A native bundle has no document at all — the photo step simply stays absent there.
export const canPickPhoto = Platform.OS === 'web' && typeof document !== 'undefined';

function readAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer la foto'));
    reader.readAsDataURL(file);
  });
}

function decode(dataUrl: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Ese archivo no es una imagen'));
    img.src = dataUrl;
  });
}

async function toSquare(dataUrl: string) {
  const img = await decode(dataUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  // Centre crop: a portrait keeps the face, a landscape keeps the middle.
  const side = Math.min(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = SIDE;
  canvas.height = SIDE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('El navegador no pudo procesar la foto');
  ctx.fillStyle = '#1a1d20';
  ctx.fillRect(0, 0, SIDE, SIDE);
  ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, SIDE, SIDE);
  return canvas.toDataURL('image/jpeg', 0.82);
}

/** Opens the browser's own picker and returns the photo downscaled, or null if dismissed. */
export function pickPhoto(options: { selfie?: boolean } = {}): Promise<string | null> {
  if (!canPickPhoto) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    // A phone opens the front camera; a computer ignores it and shows its files.
    if (options.selfie) input.capture = 'user';
    input.style.display = 'none';
    input.addEventListener('cancel', () => {
      input.remove();
      resolve(null);
    });
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return resolve(null);
      readAsDataUrl(file)
        .then(toSquare)
        .then(resolve)
        .catch(reject);
    });
    document.body.appendChild(input);
    input.click();
  });
}

/**
 * The server owns the photo — the TV board reads it from there — so the cache is
 * only what the app paints while that answer is in flight.
 */
export async function syncAvatar(): Promise<string | null> {
  const cached = await authStore.getAvatar();
  try {
    const me = await api.me();
    const avatar = me.avatar ?? null;
    if (avatar !== cached) await authStore.setAvatar(avatar);
    return avatar;
  } catch {
    return cached;
  }
}

export async function saveAvatar(dataUrl: string | null) {
  await api.setAvatar(dataUrl);
  await authStore.setAvatar(dataUrl);
}

// Reads a face photo on the phone and returns the avatar traits that match it.
// The photo is never uploaded: only the two model files are downloaded, the
// first time someone asks for a suggestion (about 25 MB, then the browser
// keeps them). It does not guess age, gender or who the person is.
import { DEFAULT_RECIPE, EYE_COLOR, HAIR_COLOR, SKIN, randomRecipe, type Recipe } from './recipe';

const VERSION = '0.10.21'; // keep equal to the version in package.json
const WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
const MODELS = 'https://storage.googleapis.com/mediapipe-models';
const FACE_MODEL = `${MODELS}/face_landmarker/face_landmarker/float16/1/face_landmarker.task`;
const PARTS_MODEL = `${MODELS}/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite`;

// categories of the segmentation model
const HAIR = 1;
const FACE_SKIN = 3;
const CLOTHES = 4;
const ACCESSORY = 5;

export class NoFaceError extends Error {}

type Tools = { face: any; parts: any };
let tools: Promise<Tools> | null = null;

function load() {
  tools ??= (async () => {
    // required here so the library only starts when a suggestion is asked for
    const vision = require('@mediapipe/tasks-vision') as typeof import('@mediapipe/tasks-vision');
    const files = await vision.FilesetResolver.forVisionTasks(WASM);
    const [face, parts] = await Promise.all([
      vision.FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: FACE_MODEL },
        runningMode: 'IMAGE',
        numFaces: 1,
        outputFaceBlendshapes: true,
      }),
      vision.ImageSegmenter.createFromOptions(files, {
        baseOptions: { modelAssetPath: PARTS_MODEL },
        runningMode: 'IMAGE',
        outputCategoryMask: true,
      }),
    ]);
    return { face, parts };
  })().catch((err) => {
    tools = null; // a dropped connection must not break the next try
    throw err;
  });
  return tools;
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Ese archivo no es una imagen'));
    img.src = src;
  });
}

type RGB = [number, number, number];

const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const luma = ([r, g, b]: RGB) => 0.299 * r + 0.587 * g + 0.114 * b;

function median(list: RGB[]): RGB | null {
  if (!list.length) return null;
  const mid = (k: number) => list.map((c) => c[k]).sort((a, b) => a - b)[list.length >> 1];
  return [mid(0), mid(1), mid(2)];
}

/** Closest palette entry. Hue counts for more than brightness, which the bar's light distorts. */
function nearest(color: RGB, palette: string[], lightWeight: number) {
  const split = (c: RGB) => {
    const y = luma(c);
    return [y, c[0] - y, c[2] - y];
  };
  const a = split(color);
  let best = palette[0];
  let score = Infinity;
  for (const hex of palette) {
    const b = split(rgb(hex));
    const d = lightWeight * (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
    if (d < score) {
      score = d;
      best = hex;
    }
  }
  return best;
}

export async function readPhoto(dataUrl: string): Promise<Partial<Recipe>> {
  const [{ face, parts }, img] = await Promise.all([load(), loadImage(dataUrl)]);
  const scale = Math.min(1, 720 / Math.max(img.naturalWidth, img.naturalHeight));
  const W = Math.round(img.naturalWidth * scale);
  const H = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, W, H);

  const found = face.detect(canvas);
  const lm: { x: number; y: number }[] | undefined = found.faceLandmarks?.[0];
  if (!lm) throw new NoFaceError('No face');

  const seg = parts.segment(canvas);
  const mw: number = seg.categoryMask.width;
  const mh: number = seg.categoryMask.height;
  const mask: Uint8Array = seg.categoryMask.getAsUint8Array().slice();
  seg.close?.();

  const pixels = ctx.getImageData(0, 0, W, H).data;
  const color = (x: number, y: number): RGB => {
    const i = (Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))) * 4;
    return [pixels[i], pixels[i + 1], pixels[i + 2]];
  };
  const part = (x: number, y: number) =>
    mask[Math.min(mh - 1, Math.max(0, Math.round((y / H) * mh))) * mw + Math.min(mw - 1, Math.max(0, Math.round((x / W) * mw)))];
  const P = (i: number) => ({ x: lm[i].x * W, y: lm[i].y * H });
  const dist = (a: number, b: number) => Math.hypot(P(a).x - P(b).x, P(a).y - P(b).y);

  const faceW = dist(234, 454);
  const faceH = dist(10, 152);

  /** Samples a disc: every colour, and how much of it is hair or an accessory. */
  const disc = (cx: number, cy: number, r: number) => {
    const all: RGB[] = [];
    let hair = 0;
    let acc = 0;
    for (let y = -r; y <= r; y += Math.max(1, r / 8)) {
      for (let x = -r; x <= r; x += Math.max(1, r / 8)) {
        if (x * x + y * y > r * r) continue;
        all.push(color(cx + x, cy + y));
        const p = part(cx + x, cy + y);
        if (p === HAIR) hair++;
        if (p === ACCESSORY) acc++;
      }
    }
    return { color: median(all)!, hair: hair / all.length, accessory: acc / all.length };
  };

  const out: Partial<Recipe> = {};

  // skin: the middle tone of the whole face; a single spot lands on a shine or a shadow too easily
  const tones: RGB[] = [];
  for (let y = P(10).y; y < P(152).y; y += 3) {
    for (let x = P(234).x; x < P(454).x; x += 3) if (part(x, y) === FACE_SKIN) tones.push(color(x, y));
  }
  const skin = median(tones) ?? disc(P(50).x, P(50).y, faceW * 0.07).color;
  out.skin = nearest(skin, SKIN, 0.6);

  // head shape
  const ratio = faceW / faceH;
  const jaw = dist(172, 397) / faceW;
  out.head = jaw > 0.83 && ratio > 0.82 ? 'square' : ratio > 0.84 ? 'round' : ratio < 0.77 ? 'oval' : 'round';

  // hair: how much there is, how far down it goes and its colour
  const hairPixels: RGB[] = [];
  let lowest = 0;
  let highest = H;
  let count = 0;
  let covered = 0;
  for (let y = 0; y < H; y += 3) {
    for (let x = 0; x < W; x += 3) {
      if (Math.abs(x - P(1).x) > faceW * 1.3) continue;
      const p = part(x, y);
      // a hat shows up as clothes or accessory right above the forehead
      if ((p === CLOTHES || p === ACCESSORY) && y < P(10).y && Math.abs(x - P(10).x) < faceW * 0.4) covered++;
      if (p !== HAIR || y > P(152).y + faceH) continue;
      // below the nose and inside the face, "hair" is a beard
      if (y > P(1).y && x > P(234).x && x < P(454).x && y < P(152).y + faceH * 0.1) continue;
      count++;
      hairPixels.push(color(x, y));
      lowest = Math.max(lowest, y);
      highest = Math.min(highest, y);
    }
  }
  const amount = (count * 9) / (faceW * faceH);
  const below = (lowest - P(152).y) / faceH;
  const above = (P(10).y - highest) / faceH;
  if (covered * 9 > faceW * faceH * 0.06) out.headgear = 'beanie';
  if (amount < 0.035) out.hair = 'bald';
  else if (below < -0.55 && (above < 0.36 || amount < 0.13)) out.hair = 'buzz';
  else if (below > 0.22) out.hair = 'long';
  else if (lowest > P(13).y) out.hair = 'shag';
  else if (above > 0.42) out.hair = 'quiff';
  else out.hair = 'shag';
  const hairColor = median(hairPixels);
  if (hairColor && amount >= 0.035) out.hairColor = nearest(hairColor, HAIR_COLOR, 1);

  // beard: hair (or much darker skin) on the chin and upper lip
  const chin = disc(P(199).x, P(199).y, faceW * 0.08);
  const jawSides = [disc(P(149).x, P(149).y - faceH * 0.05, faceW * 0.06), disc(P(378).x, P(378).y - faceH * 0.05, faceW * 0.06)];
  const lipTop = disc((P(2).x + P(0).x) / 2, (P(2).y + P(0).y) / 2, faceW * 0.035);
  const chinHair = (chin.hair * 2 + jawSides[0].hair + jawSides[1].hair) / 4;
  const darker = 1 - luma(chin.color) / Math.max(1, luma(skin));
  const lipDarker = 1 - luma(lipTop.color) / Math.max(1, luma(skin));
  if (chinHair > 0.45 || darker > 0.42) out.beard = dist(152, 17) && lowest > P(152).y && chin.hair > 0.8 && part(P(152).x, P(152).y + faceH * 0.15) === HAIR ? 'long' : 'full';
  else if (chinHair > 0.15 || (darker > 0.22 && lipDarker > 0.18)) out.beard = 'stubble';
  else if (lipTop.hair > 0.3 || lipDarker > 0.38) out.beard = 'mustache';
  else out.beard = 'none';

  // glasses: the model marks them as an accessory around the eyes and bridge
  const bridge = disc(P(168).x, P(168).y, faceW * 0.05);
  const eyes = [33, 263].map((i, k) => disc((P(i).x + P(k ? 362 : 133).x) / 2, (P(i).y + P(k ? 362 : 133).y) / 2, faceW * 0.1));
  const worn = (bridge.accessory + eyes[0].accessory + eyes[1].accessory) / 3;
  const dark = (luma(eyes[0].color) + luma(eyes[1].color)) / 2 < luma(skin) * 0.4;
  out.glasses = worn > 0.12 ? (dark ? 'wayfarer' : 'round') : 'none';

  // eye colour: a ring of the iris, skipping the pupil
  if (lm.length > 473 && !dark) {
    const ring: RGB[] = [];
    for (const [centre, edge] of [[468, 469], [473, 474]]) {
      const r = dist(centre, edge) * 0.65;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        ring.push(color(P(centre).x + Math.cos(a) * r, P(centre).y + Math.sin(a) * r * 0.6));
      }
    }
    out.eyeColor = nearest(median(ring)!, EYE_COLOR, 0.5);
  }

  // expression
  const score: Record<string, number> = {};
  for (const c of found.faceBlendshapes?.[0]?.categories ?? []) score[c.categoryName] = c.score;
  const smile = ((score.mouthSmileLeft ?? 0) + (score.mouthSmileRight ?? 0)) / 2;
  out.mouth = (score.jawOpen ?? 0) > 0.4 ? 'sing' : smile > 0.55 ? 'grin' : smile > 0.2 ? 'smile' : 'smirk';

  return out;
}

export type Suggestion = { id: string; label: string; recipe: Recipe };

/** Three takes on the same person: as they are, dressed for the stage, and wild. */
export function suggestions(traits: Partial<Recipe>): Suggestion[] {
  const base: Recipe = { ...DEFAULT_RECIPE, earrings: 'none', neck: 'none', outfit: 'tee', ...traits };
  const { head, skin, eyeColor, hairColor, beard, glasses } = base;
  return [
    { id: 'me', label: 'Como tú', recipe: base },
    {
      id: 'rock',
      label: 'Rockero',
      recipe: { ...base, outfit: 'leather', neck: 'chain', earrings: 'hoop', brows: 'angry', background: '#5a1a14' },
    },
    {
      id: 'wild',
      label: 'Salvaje',
      recipe: randomRecipe({ head, skin, eyeColor, hairColor, beard, ...(glasses !== 'none' ? { glasses } : {}) }),
    },
  ];
}

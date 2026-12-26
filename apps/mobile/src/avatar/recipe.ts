// What a Moe avatar is made of. A recipe is plain JSON: the 3D model is built
// from it, the photo suggestion returns one, and the builder edits it.

export type Option = { id: string; label: string };

const o = (id: string, label: string): Option => ({ id, label });

export const SKIN = ['#ffdcc2', '#f6c5a0', '#e8ab80', '#d29066', '#b5744b', '#935836', '#6e3f27', '#4a2a1c'];
export const HAIR_COLOR = ['#17130f', '#3a2418', '#6b4024', '#a8642c', '#d9a441', '#f1dc9a', '#b7b3ad', '#6f6a67', '#c1272d', '#ff4f9a', '#7b4dff', '#1fa6c9'];
export const EYE_COLOR = ['#4a2c18', '#7a5230', '#5d7a3a', '#3b7fb5', '#7d8c99', '#1c1a1a'];
export const BACKGROUND = ['#3a1230', '#10264a', '#4a3608', '#5a1a14', '#123528', '#2a2d33', '#f2b01e', '#ff5c9a'];

export const OPTIONS = {
  head: [o('round', 'Redonda'), o('oval', 'Ovalada'), o('square', 'Cuadrada')],
  hair: [
    o('bald', 'Calva'), o('buzz', 'Rapado'), o('quiff', 'Tupé'), o('shag', 'Greñas'), o('long', 'Melena'),
    o('curly', 'Rulos'), o('mohawk', 'Cresta'), o('spikes', 'Puntas'), o('bob', 'Flequillo'), o('ponytail', 'Coleta'), o('bun', 'Moño'),
  ],
  eyes: [o('round', 'Grandes'), o('dots', 'Puntos'), o('chill', 'Relajados'), o('fierce', 'Fieros'), o('wink', 'Guiño'), o('happy', 'Felices')],
  brows: [o('soft', 'Suaves'), o('thick', 'Gruesas'), o('angry', 'Rockeras'), o('raised', 'Arqueadas')],
  nose: [o('button', 'Chica'), o('straight', 'Recta'), o('wide', 'Ancha')],
  mouth: [o('smile', 'Sonrisa'), o('grin', 'Risa'), o('sing', 'Cantando'), o('tongue', 'Lengua'), o('smirk', 'De lado'), o('serious', 'Seria')],
  beard: [o('none', 'Sin barba'), o('stubble', 'De 3 días'), o('mustache', 'Bigote'), o('handlebar', 'Manubrio'), o('goatee', 'Candado'), o('full', 'Completa'), o('long', 'Larga')],
  glasses: [o('none', 'Sin lentes'), o('aviator', 'Aviador'), o('wayfarer', 'Clásicos'), o('round', 'Redondos'), o('star', 'Estrella')],
  headgear: [o('none', 'Nada'), o('bandana', 'Pañuelo'), o('beanie', 'Gorro'), o('cap', 'Gorra atrás'), o('cowboy', 'Vaquero'), o('tophat', 'Galera'), o('headphones', 'Audífonos'), o('eyepatch', 'Parche')],
  earrings: [o('none', 'Sin aros'), o('hoop', 'Argollas'), o('stud', 'Bolitas'), o('plug', 'Expansores')],
  piercing: [o('none', 'Sin piercing'), o('septum', 'Septum'), o('nostril', 'Nariz'), o('lip', 'Labio')],
  paint: [o('none', 'Sin pintura'), o('bolt', 'Rayo'), o('star', 'Estrella'), o('stripes', 'Rayas')],
  neck: [o('none', 'Nada'), o('chain', 'Cadena'), o('choker', 'Choker'), o('pick', 'Púa')],
  outfit: [o('tee', 'Polera'), o('leather', 'Cuero'), o('denim', 'Jean'), o('flannel', 'Franela')],
} as const;

export type ListKey = keyof typeof OPTIONS;
export type ColorKey = 'skin' | 'hairColor' | 'eyeColor' | 'background';

export type Recipe = Record<ListKey, string> & Record<ColorKey, string>;

export const DEFAULT_RECIPE: Recipe = {
  head: 'round', skin: SKIN[2], hair: 'shag', hairColor: HAIR_COLOR[1], eyes: 'round', eyeColor: EYE_COLOR[0],
  brows: 'soft', nose: 'button', mouth: 'grin', beard: 'none', glasses: 'none', headgear: 'none', earrings: 'hoop',
  piercing: 'none', paint: 'none', neck: 'chain', outfit: 'leather', background: BACKGROUND[0],
};

const COLORS: Record<ColorKey, string[]> = { skin: SKIN, hairColor: HAIR_COLOR, eyeColor: EYE_COLOR, background: BACKGROUND };

/** Anything stored or received is read through this: unknown values fall back to the default. */
export function toRecipe(value: unknown): Recipe {
  const src = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const out: Recipe = { ...DEFAULT_RECIPE };
  for (const key of Object.keys(OPTIONS) as ListKey[]) {
    if (OPTIONS[key].some((x) => x.id === src[key])) out[key] = src[key] as string;
  }
  for (const key of Object.keys(COLORS) as ColorKey[]) {
    if (COLORS[key].includes(src[key] as string)) out[key] = src[key] as string;
  }
  return out;
}

const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
/** Mostly "none": a random avatar wearing everything at once reads as noise. */
const maybe = (list: readonly Option[], chance: number) => (Math.random() < chance ? pick(list.slice(1)).id : list[0].id);

/** A random rocker. `keep` pins the traits that must survive (the ones read from a photo). */
export function randomRecipe(keep: Partial<Recipe> = {}): Recipe {
  const out: Recipe = {
    head: pick(OPTIONS.head).id,
    skin: pick(SKIN),
    hair: pick(OPTIONS.hair.slice(1)).id,
    hairColor: pick(HAIR_COLOR),
    eyes: pick(OPTIONS.eyes).id,
    eyeColor: pick(EYE_COLOR),
    brows: pick(OPTIONS.brows).id,
    nose: pick(OPTIONS.nose).id,
    mouth: pick(OPTIONS.mouth).id,
    beard: maybe(OPTIONS.beard, 0.3),
    glasses: maybe(OPTIONS.glasses, 0.35),
    headgear: maybe(OPTIONS.headgear, 0.4),
    earrings: maybe(OPTIONS.earrings, 0.6),
    piercing: maybe(OPTIONS.piercing, 0.25),
    paint: maybe(OPTIONS.paint, 0.2),
    neck: maybe(OPTIONS.neck, 0.6),
    outfit: pick(OPTIONS.outfit).id,
    background: pick(BACKGROUND),
    ...keep,
  };
  if (out.headgear === 'eyepatch' && out.glasses !== 'none') out.headgear = 'none';
  return out;
}

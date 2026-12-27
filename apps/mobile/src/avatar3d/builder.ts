// The 3D builder behind the contract the sign-up screens use. Loaded on demand,
// so three.js only reaches phones that open the avatar step.
import { BACKGROUND, DEFAULT_RECIPE, EYE_COLOR, HAIR_COLOR, OPTIONS, SKIN, toRecipe, type ListKey } from '../avatar/recipe';
import { createStage, REST_TURN } from '../avatar/stage';
import { readPhoto, suggestion } from '../avatar/suggest';
import type { AvatarChoice, AvatarEngine, AvatarSection } from './contract';

/** The first suggestion downloads the face models; past this the guest builds by hand. */
const SUGGEST_TIMEOUT_MS = 45_000;

/** A choice that offers a few of its options; the rest stay valid for selfie suggestions. */
const pick = (id: ListKey, label: string, show: 'head' | 'body', offered: string[]): AvatarChoice => ({
  id,
  label,
  show,
  options: OPTIONS[id].map((x) => ({ ...x, extra: !offered.includes(x.id) })),
});

// names follow the order of the palettes in recipe.ts
const colors = (id: string, label: string, values: string[], names: string[], offered: number[]): AvatarChoice => ({
  id,
  label,
  show: 'color',
  options: values.map((value, i) => ({ id: value, label: names[i], swatch: value, extra: !offered.includes(i) })),
});

// Four tabs, two choices each, nothing to scroll sideways.
const sections: AvatarSection[] = [
  {
    id: 'hair',
    label: 'Pelo',
    choices: [
      pick('hair', 'Corte', 'head', ['bald', 'buzz', 'quiff', 'shag', 'long', 'curly', 'mohawk', 'ponytail']),
      colors('hairColor', 'Color de pelo', HAIR_COLOR, ['Negro', 'Castaño oscuro', 'Castaño', 'Cobrizo', 'Rubio', 'Platinado', 'Canoso', 'Gris oscuro', 'Rojo', 'Rosado', 'Violeta', 'Celeste'], [0, 1, 4, 6, 8, 10]),
    ],
  },
  {
    id: 'face',
    label: 'Cara',
    choices: [
      colors('skin', 'Tono de piel', SKIN, ['Muy claro', 'Claro', 'Medio claro', 'Medio', 'Moreno', 'Moreno oscuro', 'Oscuro', 'Muy oscuro'], [0, 1, 2, 4, 6, 7]),
      pick('beard', 'Barba', 'head', ['none', 'stubble', 'mustache', 'full']),
    ],
  },
  {
    id: 'extras',
    label: 'Accesorios',
    choices: [
      pick('glasses', 'Lentes', 'head', ['none', 'aviator', 'wayfarer', 'round']),
      pick('headgear', 'En la cabeza', 'head', ['none', 'bandana', 'beanie', 'cap']),
    ],
  },
  {
    id: 'clothes',
    label: 'Ropa',
    choices: [
      pick('outfit', 'Prenda', 'body', ['tee', 'leather', 'denim', 'flannel']),
      colors('background', 'Color de fondo', BACKGROUND, ['Rojo sangre', 'Ámbar', 'Morado', 'Azul noche', 'Verde', 'Carbón', 'Amarillo', 'Rosado'], [0, 1, 2, 3, 4, 5]),
    ],
  },
];

export const engine: AvatarEngine = {
  sections,
  defaultConfig: () => ({ ...DEFAULT_RECIPE }),

  async suggest(photo) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('La foto tardó demasiado')), SUGGEST_TIMEOUT_MS);
    });
    try {
      return suggestion(await Promise.race([readPhoto(photo), late]));
    } finally {
      clearTimeout(timer);
    }
  },

  thumbnails() {
    const stage = createStage(document.createElement('canvas'));
    return {
      picture: (config, show) => stage.portrait(toRecipe(config), show),
      dispose: () => stage.dispose(),
    };
  },

  mount(canvas, { reducedMotion }) {
    const stage = createStage(canvas); // throws without WebGL
    canvas.style.touchAction = 'pan-y';
    canvas.style.cursor = 'grab';

    let recipe = toRecipe(DEFAULT_RECIPE);
    let user = 0; // how far the guest has turned the figure
    let from: number | null = null;
    let touched = false;
    let frame = 0;

    const layout = () => {
      if (!canvas.clientWidth || !canvas.clientHeight) return;
      stage.resize(canvas.clientWidth, canvas.clientHeight);
      stage.render();
    };
    const observer = new ResizeObserver(layout);

    const down = (e: PointerEvent) => {
      from = e.clientX;
      touched = true;
      canvas.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (from === null) return;
      user = Math.max(-1, Math.min(1, user + (e.clientX - from) * 0.01));
      from = e.clientX;
      stage.turn(REST_TURN + user);
      stage.render();
    };
    const up = () => {
      from = null;
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);

    // a slow sway until the guest takes hold; none when they asked for less motion
    const sway = (time: number) => {
      if (touched) return;
      stage.turn(REST_TURN + Math.sin(time / 1400) * 0.18);
      stage.render();
      frame = requestAnimationFrame(sway);
    };

    stage.set(recipe);
    layout();
    observer.observe(canvas);
    if (!reducedMotion) frame = requestAnimationFrame(sway);

    return {
      update(config) {
        recipe = toRecipe(config);
        stage.set(recipe);
        stage.render();
      },
      snapshot: () => stage.photo(recipe),
      dispose() {
        cancelAnimationFrame(frame);
        observer.disconnect();
        canvas.removeEventListener('pointerdown', down);
        canvas.removeEventListener('pointermove', move);
        canvas.removeEventListener('pointerup', up);
        canvas.removeEventListener('pointercancel', up);
        stage.dispose();
      },
    };
  },
};

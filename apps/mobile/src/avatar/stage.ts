// The studio the figure is photographed in: one renderer for the live preview
// and the picture that gets saved.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildAvatar, disposeAvatar } from './model';
import type { Recipe } from './recipe';

/** The three-quarter view the figure rests at, in the preview and in the saved photo. */
export const REST_TURN = -0.26;

// The API accepts 90 000 characters of data URL; stay well under it.
const PHOTO_SIDE = 256;
const PHOTO_MAX_CHARS = 85_000;
// Twice the size of an option button, for sharp phones.
const THUMB_SIDE = 160;

export function createStage(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  // no tone mapping: the skin and hair swatches must come out the colour they show
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment(renderer);
  const env = pmrem.fromScene(room, 0.04);
  scene.environment = env.texture;
  pmrem.dispose();

  const light = (color: number, power: number, x: number, y: number, z: number) => {
    const l = new THREE.DirectionalLight(color, power);
    l.position.set(x, y, z);
    scene.add(l);
  };
  light(0xfff1e0, 0.9, 2.5, 3, 4);
  // rim lights in the house colours: blood red on one side, amber on the other
  light(0xff4326, 1.4, -4, 1, -2);
  light(0xffa21c, 1.1, 4, 0.5, -2.5);

  const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 50);
  camera.position.set(0, 0.1, 9.9);
  camera.lookAt(0, -0.2, 0);

  const pivot = new THREE.Group();
  pivot.rotation.y = REST_TURN;
  scene.add(pivot);
  let figure: THREE.Group | null = null;
  let backdrop: THREE.CanvasTexture | null = null;
  let size = { w: 1, h: 1, ratio: 1 };

  function setBackground(color: string) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(128, 100, 10, 128, 128, 190);
    g.addColorStop(0, color);
    g.addColorStop(1, '#' + new THREE.Color(color).multiplyScalar(0.18).getHexString());
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    backdrop?.dispose();
    backdrop = new THREE.CanvasTexture(c);
    backdrop.colorSpace = THREE.SRGBColorSpace;
    scene.background = backdrop;
  }

  function set(recipe: Recipe) {
    if (figure) {
      pivot.remove(figure);
      disposeAvatar(figure);
    }
    figure = buildAvatar(recipe);
    // the studio reflections are for gloss and metal; at full strength they bleach matte colours
    figure.traverse((obj) => {
      const m = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m && m.metalness < 0.5) m.envMapIntensity = 0.42;
    });
    pivot.add(figure);
    setBackground(recipe.background);
  }

  const render = () => renderer.render(scene, camera);

  function resize(w: number, h: number) {
    size = { w, h, ratio: Math.min(window.devicePixelRatio || 1, 2) };
    renderer.setPixelRatio(size.ratio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // never crop the figure sideways on a tall box
    camera.zoom = Math.min(1, w / h);
    camera.updateProjectionMatrix();
  }

  /** A square picture of a recipe, facing front. Leaves the preview as it was. */
  function photograph(recipe: Recipe, side: number, quality: number): string {
    const keep = figure;
    const keepBackground = scene.background;
    const keepTurn = pivot.rotation.y;
    if (keep) pivot.remove(keep);
    figure = null;
    backdrop = null;
    set(recipe);
    pivot.rotation.y = REST_TURN;
    renderer.setPixelRatio(1);
    renderer.setSize(side, side, false);
    camera.aspect = camera.zoom = 1;
    camera.updateProjectionMatrix();
    render();
    const url = canvas.toDataURL('image/jpeg', quality);

    pivot.remove(figure!);
    disposeAvatar(figure!);
    (scene.background as unknown as THREE.Texture).dispose();
    figure = keep;
    if (keep) pivot.add(keep);
    scene.background = keepBackground;
    backdrop = keepBackground as THREE.CanvasTexture | null;
    pivot.rotation.y = keepTurn;
    resize(size.w, size.h);
    render();
    return url;
  }

  /** A small picture for an option button; `head` frames the face, `body` the clothes. */
  function portrait(recipe: Recipe, show: 'head' | 'body'): string {
    set(recipe);
    pivot.rotation.y = REST_TURN;
    renderer.setPixelRatio(1);
    renderer.setSize(THUMB_SIDE, THUMB_SIDE, false);
    camera.aspect = 1;
    camera.zoom = show === 'head' ? 1.38 : 1.2;
    camera.position.y = show === 'head' ? 0.4 : -0.75;
    camera.updateProjectionMatrix();
    render();
    return canvas.toDataURL('image/jpeg', 0.85);
  }

  return {
    portrait,
    set,
    resize,
    render,
    turn(y: number) {
      pivot.rotation.y = y;
    },
    photo(recipe: Recipe) {
      for (const q of [0.9, 0.8, 0.65]) {
        const url = photograph(recipe, PHOTO_SIDE, q);
        if (url.length <= PHOTO_MAX_CHARS) return url;
      }
      return photograph(recipe, PHOTO_SIDE, 0.5);
    },
    dispose() {
      if (figure) disposeAvatar(figure);
      backdrop?.dispose();
      env.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

export type Stage = ReturnType<typeof createStage>;

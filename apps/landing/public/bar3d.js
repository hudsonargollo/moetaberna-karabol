// Walkable 3D recreation of Moe Taberna for the landing page, built on the
// vendored three.js module. The room is modelled from a video of the real bar,
// and the mural, neons, posters, TVs and shirts are cut from that footage
// (./assets/bar3d).
//
//   z-  ┌──────────── stage · drums · yellow neon ────────────┐
//       │ brick column                              door      │
//       │ red bench      6   7   8   9   10      red booths   │
//       │                 5   4   3              guitar · TV  │
//       │ ┌ mural block ┐           2          ┌─ bar + 7 ─┐  │
//       │ └─ CHEERS ────┘  2 + couch    1      └─ stools ──┘  │
//   z+  └────────────── entrance ───────── red bench · shirts ┘
//
// Controls: drag to look, tap the floor to walk (or WASD / arrows), pinch to
// zoom, tap a table to reserve it. The page keeps scrolling over the canvas;
// full screen takes every gesture.

// Loaded on demand: phones only need it once they reach the 3D bar.
let THREE;

const VENUE_SLUG = 'moetaberna';
const API_BASE = '/api';
const ASSETS = '/assets/bar3d';

// Fallback layout used when the API can't be reached (offline preview / dev),
// so the scene and its click targets always work.
const FALLBACK_TABLES = [
  { id: 'local-1', label: 'Mesa 1' }, { id: 'local-2', label: 'Mesa 2' },
  { id: 'local-3', label: 'Mesa 3' }, { id: 'local-4', label: 'Mesa 4' },
  { id: 'local-5', label: 'Mesa 5' }, { id: 'local-6', label: 'Mesa 6' },
  { id: 'local-7', label: 'Mesa 7' }, { id: 'local-8', label: 'Mesa 8' },
  { id: 'local-9', label: 'Barra 1' }, { id: 'local-10', label: 'Barra 2' },
];

// Where each numbered table card stands in the real room.
const TABLE_SPOTS = {
  1: [0.9, 4.6], 2: [0.55, 2.65], 3: [0.0, 0.8], 4: [-0.5, -1.05], 5: [-1.0, -2.9],
  6: [-1.55, -4.7], 7: [0.0, -6.15], 8: [0.55, -4.9], 9: [1.1, -3.4], 10: [1.55, -1.75],
};
const STOOL_Z = [-0.85, -0.15, 0.55, 1.25, 1.95, 2.65, 3.3];
const BARRA_STOOLS = { 1: 1, 2: 4 };     // "Barra N" → index into STOOL_Z

const ROOM = { xL: -3.6, xR: 4.2, zB: -9, zF: 6.5, h: 3.0 };
const EYE = 1.62;

// Named spots the buttons glide to: position, heading (yaw) and tilt.
const VIEWS = {
  entrada: { label: 'Entrada', x: 0.35, z: 6.2, yaw: 0.24, pitch: -0.07 },
  barra: { label: 'Barra', x: -1.15, z: 1.75, yaw: -1.55, pitch: -0.07 },
  mesas: { label: 'Mesas', x: -0.9, z: 0.1, yaw: -0.62, pitch: -0.2 },
  escenario: { label: 'Escenario', x: 0.0, z: -2.1, yaw: 0.03, pitch: -0.09 },
};

// The nook on the mural wall: two unnumbered tables between the wall and a
// couch that faces it. `u` runs along the wall (towards the stage), `v` away from it.
const MURAL = { x: -2.6, z: 3.65, ry: Math.atan2(2.5, 2.0) };
const onMural = (u, v) => [
  MURAL.x + u * Math.cos(MURAL.ry) + v * Math.sin(MURAL.ry),
  MURAL.z - u * Math.sin(MURAL.ry) + v * Math.cos(MURAL.ry),
];
function inNook(x, z) {
  const dx = x - MURAL.x, dz = z - MURAL.z, c = Math.cos(MURAL.ry), s = Math.sin(MURAL.ry);
  return Math.abs(dx * c - dz * s) < 1.3 && dx * s + dz * c < 1.78;
}

// Solid things a visitor walks around: [x0, x1, z0, z1].
const BLOCKS = [
  [1.45, 4.2, -1.65, 3.75],     // bar and its stools
  [2.45, 4.2, -8.2, -2.15],     // booths
  [2.85, 4.2, 3.75, 6.5],       // entrance bench
  [-3.6, -2.7, -6.4, -5.3],     // bench by the stage
];

function blocked(x, z) {
  if (x < -3.3 || x > 3.9 || z < -6.75 || z > 6.2) return true;
  if (inNook(x, z)) return true;
  if (BLOCKS.some(([a, b, c, d]) => x > a && x < b && z > c && z < d)) return true;
  // the angled mural block: behind the line (-3.6,4.9) → (-1.6,2.4)
  return x < -1.36 && z > 1.05 && (x + 3.6) * 0.78 + (z - 4.9) * 0.625 < 0.28;
}
function clearLine(a, b) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.12);
  for (let i = 1; i <= n; i++) {
    if (blocked(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false;
  }
  return true;
}
// Straight there when nothing is in the way, otherwise through the middle aisle.
function route(from, to) {
  if (clearLine(from, to)) return [to];
  const pts = [{ x: -0.2, z: from.z }, { x: -0.2, z: to.z }, to];
  const path = [];
  let at = from;
  for (const p of pts) {
    if (!clearLine(at, p)) continue;
    path.push(p);
    at = p;
  }
  return path;
}

export async function initBarScene(container) {
  THREE ??= await import('./vendor/three.module.min.js');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
  renderer.setPixelRatio(pixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  container.appendChild(renderer.domElement);
  const el = renderer.domElement;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0906);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.08, 40);
  camera.rotation.order = 'YXZ';

  let dirty = true;
  const manager = new THREE.LoadingManager();
  manager.onLoad = () => { dirty = true; };
  manager.onProgress = () => { dirty = true; };
  const loader = new THREE.TextureLoader(manager);
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // ---- textures ----
  function photo(name) {
    const t = loader.load(`${ASSETS}/${name}.webp`);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = maxAniso;
    return t;
  }
  function paint(w, h, draw, repeat) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = maxAniso;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
    return t;
  }
  // deterministic noise, so the room looks the same on every visit
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  const tiles = (repeat) => paint(256, 256, (g, w) => {
    g.fillStyle = '#d9d3c2'; g.fillRect(0, 0, w, w);
    for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(120,110,90,${rnd() * 0.09})`; g.fillRect(rnd() * w, rnd() * w, 3, 3); }
    g.strokeStyle = '#a49c88'; g.lineWidth = 3; g.strokeRect(0, 0, w, w);
  }, repeat);
  const bricks = (repeat, base = [128, 66, 40]) => paint(256, 256, (g, w) => {
    g.fillStyle = '#4a3a30'; g.fillRect(0, 0, w, w);
    for (let row = 0; row < 12; row++) {
      for (let col = -1; col < 5; col++) {
        const k = 0.65 + rnd() * 0.7;
        g.fillStyle = `rgb(${base.map((v) => Math.min(255, v * k) | 0).join()})`;
        g.fillRect(col * 64 + (row % 2) * 32 + 2, row * 21.33 + 2, 60, 18);
      }
    }
  }, repeat);
  const wood = (repeat, a = '#8a5024', planks = 1) => paint(256, 256, (g, w) => {
    g.fillStyle = a; g.fillRect(0, 0, w, w);
    for (let i = 0; i < 140; i++) {
      g.strokeStyle = rnd() > 0.5 ? `rgba(40,18,6,${rnd() * 0.35})` : `rgba(255,190,120,${rnd() * 0.14})`;
      g.lineWidth = 1 + rnd() * 3;
      const x = rnd() * w;
      g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + rnd() * 16 - 8, 80, x + rnd() * 16 - 8, 170, x, w); g.stroke();
    }
    g.fillStyle = 'rgba(20,8,2,0.65)';
    for (let i = 0; i < planks; i++) g.fillRect((i * w) / planks, 0, 3, w);
  }, repeat);
  // button-tufted red vinyl, as on the couch and booths
  const tufted = (repeat) => paint(256, 256, (g, w) => {
    g.fillStyle = '#b4171f'; g.fillRect(0, 0, w, w);
    for (let i = 0; i <= 4; i++) {
      for (let j = 0; j <= 4; j++) {
        const x = i * 64 + (j % 2) * 32, y = j * 64;
        const r = g.createRadialGradient(x, y, 2, x, y, 30);
        r.addColorStop(0, 'rgba(60,0,0,0.55)'); r.addColorStop(1, 'rgba(30,0,0,0)');
        g.fillStyle = r; g.fillRect(x - 30, y - 30, 60, 60);
        g.fillStyle = '#d63a3a'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill();
      }
    }
  }, repeat);
  const radial = (inner) => paint(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, inner); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  });
  const glowTex = radial('rgba(255,255,255,1)');
  const shadeTex = radial('rgba(0,0,0,0.75)');

  // ---- materials + helpers ----
  const std = (color, roughness = 0.8, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });
  const M = {
    black: std(0x26231f, 0.92),
    matte: std(0x121113, 0.7),
    vinyl: std(0x1a191c, 0.38),
    red: std(0xc01c22, 0.42),
    tufted: std(0xffffff, 0.42, { map: tufted([2, 1]) }),
    chrome: std(0xd8dde0, 0.22, { metalness: 0.9, emissive: 0x2a3a38 }),
    brass: std(0xd9b44a, 0.3, { metalness: 0.85, emissive: 0x241800 }),
    white: std(0xe9e6da, 0.5, { emissive: 0x2a2820 }),
    wood: std(0xffffff, 0.32, { map: wood([1, 1]) }),
    legs: std(0xffffff, 0.55, { map: wood([1, 1], '#b9752e') }),
    dark: std(0xffffff, 0.35, { map: wood([2, 1], '#3b2112') }),
    pump: std(0xf2f2f2, 0.4),
    gel: std(0x8fd4ec, 0.1, { transparent: true, opacity: 0.75, emissive: 0x11333d }),
    ash: std(0x6a35d8, 0.35, { emissive: 0x1d0a48 }),
    olive: std(0x6d683c, 0.55),
  };
  const add = (mesh, x, y, z, parent = scene) => { mesh.position.set(x, y, z); parent.add(mesh); return mesh; };
  const box = (w, h, d, mat, x, y, z, parent) => add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y, z, parent);
  const cyl = (rt, rb, h, mat, x, y, z, seg = 20, parent) => add(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat), x, y, z, parent);
  function plane(w, h, mat, x, y, z, ry = 0, parent) {
    const m = add(new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat), x, y, z, parent);
    m.rotation.y = ry;
    return m;
  }
  // a surface that already carries the venue's own light (photo, screen, neon)
  const lit = (map, extra = {}) => new THREE.MeshBasicMaterial({ map, toneMapped: false, ...extra });
  const tint = (name, color = 0xc4c4c4) => lit(photo(name), { color });
  const additive = (map, color = 0xffffff, opacity = 1) => new THREE.MeshBasicMaterial({
    map, color, opacity, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  const halo = (color, w, h, x, y, z, ry = 0, opacity = 0.35) => plane(w, h, additive(glowTex, color, opacity), x, y, z, ry);
  function floorGlow(color, w, d, x, z, opacity, y = 0.012) {
    const m = plane(w, d, additive(glowTex, color, opacity), x, y, z);
    m.rotation.x = -Math.PI / 2;
    return m;
  }
  // many copies of one part, one draw call
  function copies(geo, mat, list) {
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    const o = new THREE.Object3D();
    list.forEach(([x, y, z, rx = 0, ry = 0, rz = 0, s = 1], i) => {
      // yaw goes first when a part is both turned and tilted
      o.position.set(x, y, z); o.rotation.set(rx, ry, rz, ry && rz ? 'YXZ' : 'XYZ'); o.scale.setScalar(s); o.updateMatrix();
      inst.setMatrixAt(i, o.matrix);
    });
    scene.add(inst);
    return inst;
  }
  const shadows = [];
  const shade = (x, z, s, y = 0.006) => shadows.push([x, y, z, -Math.PI / 2, 0, 0, s]);

  // ---- light: warm ceiling, teal under the bar, purple on the drums ----
  scene.add(new THREE.AmbientLight(0x8a7458, 1.1));
  scene.add(new THREE.HemisphereLight(0xffe2a8, 0x1a2a24, 0.7));
  const point = (color, power, dist, x, y, z) => add(new THREE.PointLight(color, power, dist, 1.8), x, y, z);
  point(0xffca6a, 11, 9, -0.1, 2.6, 4.3);
  point(0xffb830, 10, 9, 0.6, 2.7, 0.4);
  point(0xffb21e, 9, 6, 3.1, 2.1, 0.7);
  point(0x1fe8b4, 5, 4.5, 1.6, 0.55, 1.2);
  point(0xffa63a, 8, 7, 1.0, 2.6, -4.0);
  const stageLight = point(0xa128ff, 12, 6, -0.4, 1.0, -7.6);

  const W = ROOM.xR - ROOM.xL, D = ROOM.zF - ROOM.zB, xm = (ROOM.xL + ROOM.xR) / 2, zm = (ROOM.zB + ROOM.zF) / 2;

  // ---- shell ----
  const floor = plane(W, D, std(0xffffff, 0.26, { map: tiles([W / 0.6, D / 0.6]), metalness: 0.05 }), xm, 0, zm);
  floor.rotation.x = -Math.PI / 2;
  const ceiling = plane(W, D, std(0x2a2318, 0.95), xm, ROOM.h, zm);
  ceiling.rotation.x = Math.PI / 2;
  plane(W, ROOM.h, M.black, xm, ROOM.h / 2, ROOM.zB, 0);
  plane(W, ROOM.h, M.black, xm, ROOM.h / 2, ROOM.zF, Math.PI);
  plane(D, ROOM.h, M.black, ROOM.xL, ROOM.h / 2, zm, Math.PI / 2);
  plane(D, ROOM.h, M.black, ROOM.xR, ROOM.h / 2, zm, -Math.PI / 2);
  // wooden wainscot behind the booths
  box(0.04, 0.95, 7.4, M.dark, ROOM.xR - 0.02, 0.475, -5.3);

  // the left wall is barely in the footage: kept plain, so it doesn't read as a hole
  box(0.04, 0.95, 10.2, M.dark, ROOM.xL + 0.02, 0.475, -3.8);
  halo(0x7a3ad0, 5.0, 2.4, ROOM.xL + 0.05, 1.7, -5.6, Math.PI / 2, 0.16);
  halo(0xffa63a, 4.0, 2.2, ROOM.xL + 0.05, 1.9, -1.2, Math.PI / 2, 0.14);

  // ---- the mural block by the entrance ----
  {
    const shape = new THREE.Shape([[-3.6, 4.9], [-1.6, 2.4], [-1.6, 1.3], [-3.6, 1.3]].map(([x, z]) => new THREE.Vector2(x, z)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: ROOM.h, bevelEnabled: false });
    geo.rotateX(Math.PI / 2);
    add(new THREE.Mesh(geo, M.matte), 0, ROOM.h, 0);
    const face = new THREE.Group();
    face.position.set(MURAL.x, 0, MURAL.z);
    face.rotation.y = MURAL.ry;
    scene.add(face);
    const len = 3.2;
    plane(len, 1.8, tint('mural', 0xd0d0d0), 0, 1.2, 0.012, 0, face);
    plane(len, 0.3, lit(wood([4, 0.2], '#4d2a14', 2), { color: 0xaaaaaa }), 0, 0.15, 0.012, 0, face);
    plane(len, 0.88, tint('cheers', 0xdedede), 0, 2.56, 0.012, 0, face);
    box(len, 0.08, 0.07, std(0x7a6420, 0.5), 0, 2.11, 0.04, face);
    plane(0.7, 0.45, additive(glowTex, 0xff7a2a, 0.3), 0.15, 2.55, 0.03, 0, face);
    // screen and pillar on the block's far corner
    box(0.06, 0.45, 0.72, M.matte, -1.57, 2.35, 1.85);
    plane(0.66, 0.39, tint('tv-wall'), -1.53, 2.35, 1.85, Math.PI / 2);
    box(0.09, ROOM.h, 0.09, M.matte, -1.6, 1.5, 2.4);
    floorGlow(0x1fe8b4, 0.5, 3.4, -2.55, 3.7, 0.18).rotation.z = Math.atan2(2.0, 2.5);
  }
  // planks and brick on the wall left of the mural
  plane(1.6, 2.08, std(0xffffff, 0.6, { map: wood([1, 1], '#6d3a18', 4) }), ROOM.xL + 0.01, 1.04, 5.7, Math.PI / 2);
  plane(1.6, 0.92, std(0xffffff, 0.9, { map: bricks([1.6, 0.9]) }), ROOM.xL + 0.01, 2.54, 5.7, Math.PI / 2);
  // entrance door
  box(1.1, 2.25, 0.06, std(0x5e1116, 0.5), -0.6, 1.12, ROOM.zF - 0.03);
  box(0.46, 0.9, 0.02, std(0x2b1a10, 0.3), -0.6, 1.45, ROOM.zF - 0.07);

  // ---- red tufted couch, facing the mural wall ----
  {
    const couch = new THREE.Group();
    couch.position.set(MURAL.x, 0, MURAL.z);
    couch.rotation.y = MURAL.ry;
    scene.add(couch);
    box(2.1, 0.44, 0.55, M.red, 0, 0.22, 1.2, couch);
    box(2.1, 0.42, 0.18, M.tufted, 0, 0.65, 1.53, couch);
    box(2.1, 0.44, 0.17, M.red, 0, 0.22, 1.55, couch);
    cyl(0.09, 0.09, 2.1, M.tufted, 0, 0.86, 1.53, 16, couch).rotation.z = Math.PI / 2;
    [-0.6, 0.6].forEach((u) => { const [x, z] = onMural(u, 1.35); shade(x, z, 1.5); });
  }

  // ---- the bar ----
  box(0.55, 1.06, 4.75, M.olive, 2.38, 0.53, 1.125);
  box(0.8, 0.07, 4.85, std(0x17100c, 0.18, { metalness: 0.2 }), 2.34, 1.1, 1.12);
  cyl(0.28, 0.28, 1.06, M.olive, 2.38, 0.53, -1.25, 24);
  cyl(0.42, 0.42, 0.07, std(0x17100c, 0.18), 2.34, 1.1, -1.25, 24);
  const led = lit(null, { color: 0x4dffc8 });
  box(0.02, 0.035, 4.75, led, 2.1, 1.04, 1.125);
  halo(0x21f0b4, 5.2, 0.8, 2.09, 0.98, 1.125, -Math.PI / 2, 0.42);
  floorGlow(0x19e8ac, 1.9, 6.2, 1.85, 1.1, 0.34);
  // taps, jugs and odds and ends on the counter
  cyl(0.07, 0.09, 0.42, M.chrome, 2.45, 1.35, 0.75);
  [-0.1, 0.1].forEach((dz) => cyl(0.018, 0.03, 0.2, M.matte, 2.36, 1.62, 0.75 + dz, 8));
  [-0.9, -0.75, 1.55, 2.2].forEach((z, i) => cyl(0.06, 0.05, 0.2, M.gel, 2.3 + (i % 2) * 0.12, 1.235, z, 12));
  box(0.02, 0.22, 0.34, lit(null, { color: 0x9fb8c8 }), 2.55, 1.28, 2.75);
  box(0.24, 0.02, 0.34, M.chrome, 2.43, 1.145, 2.75);

  // back bar: lit shelves and bottles
  box(0.4, 1.0, 3.0, M.dark, 3.98, 0.5, 0.45);
  plane(2.3, 0.85, lit(bricks([2.4, 0.8], [190, 140, 60]), { color: 0xc89a40 }), ROOM.xR - 0.015, 1.5, 0.7, -Math.PI / 2);
  const bottles = [];
  [1.04, 1.44, 1.84].forEach((y) => {
    box(0.26, 0.03, 2.3, M.chrome, 4.05, y - 0.02, 0.7);
    for (let z = -0.38; z < 1.8; z += 0.13) bottles.push([4.03 + rnd() * 0.04, y, z + rnd() * 0.02, 0, 0, 0, 0.8 + rnd() * 0.3]);
  });
  const bottleGeo = new THREE.LatheGeometry([[0, 0], [0.045, 0], [0.045, 0.19], [0.016, 0.25], [0.016, 0.33], [0, 0.33]].map(([x, y]) => new THREE.Vector2(x, y)), 10);
  const glass = copies(bottleGeo, std(0xffffff, 0.15, { metalness: 0.15, emissive: 0x241a08 }), bottles);
  const liquor = [0x3f8a4a, 0xa0581c, 0xd8c9a0, 0x8c1f2f, 0xc9992e, 0x2a5a90].map((c) => new THREE.Color(c));
  bottles.forEach((_, i) => glass.setColorAt(i, liquor[(rnd() * liquor.length) | 0]));

  // fridges
  [2.22, 2.9].forEach((z) => {
    box(0.55, 1.95, 0.64, M.matte, 3.9, 0.975, z);
    plane(0.58, 1.92, tint('fridge', 0xd4d4d4), 3.615, 0.99, z, -Math.PI / 2);
  });
  halo(0xcfe8ff, 1.8, 2.2, 3.58, 1.3, 2.55, -Math.PI / 2, 0.12);

  // signs and screens above the back bar
  const barWall = (name, w, h, y, z, color) => plane(w, h, tint(name, color), ROOM.xR - 0.03, y, z, -Math.PI / 2);
  plane(1.45, 0.8, additive(photo('moe-bar')), ROOM.xR - 0.02, 2.35, 0.75, -Math.PI / 2);
  halo(0xffd21a, 2.4, 1.5, ROOM.xR - 0.05, 2.35, 0.75, -Math.PI / 2, 0.22);
  barWall('tv-acdc', 0.92, 0.53, 2.05, -0.7, 0xe0e0e0);
  barWall('tv-acdc', 0.92, 0.53, 2.56, 2.6, 0xe0e0e0);
  plane(0.5, 0.5, tint('beer', 0xeeeeee), ROOM.xR - 0.06, 1.5, -0.62, -Math.PI / 2);
  halo(0xffc21a, 1.3, 1.3, ROOM.xR - 0.07, 1.5, -0.62, -Math.PI / 2, 0.3);
  plane(0.46, 0.34, tint('yes', 0xeeeeee), 3.86, 1.78, 1.62, -Math.PI / 2);
  halo(0xff9a1a, 1.0, 0.8, 3.85, 1.78, 1.62, -Math.PI / 2, 0.3);
  box(0.22, 0.27, 0.92, M.white, 4.09, 2.7, -0.7);

  // brick band with the shirts, mirror nook and poster towards the entrance
  plane(3.2, 1.0, std(0xffffff, 0.9, { map: bricks([3.2, 1]), emissive: 0x1c0e04 }), ROOM.xR - 0.01, 2.5, 4.9, -Math.PI / 2);
  plane(1.55, 0.78, tint('shirts'), ROOM.xR - 0.02, 2.48, 4.35, -Math.PI / 2);
  box(0.06, 0.07, 3.2, std(0x6a4a1c, 0.5), ROOM.xR - 0.03, 1.98, 4.9);
  plane(0.7, 1.9, std(0x20303a, 0.08, { metalness: 0.9 }), ROOM.xR - 0.012, 0.99, 3.65, -Math.PI / 2);
  const tree = cyl(0.01, 0.2, 0.55, std(0x2a1a44, 0.6, { emissive: 0x4a1a80 }), 3.9, 1.0, 3.66, 10);
  halo(0xb050ff, 0.8, 0.8, 3.86, tree.position.y, 3.66, -Math.PI / 2, 0.35);
  barWall('stones', 0.66, 0.66, 1.45, 5.05);
  // entrance bench, long table and table mats
  box(0.55, 0.45, 2.5, M.red, 3.92, 0.225, 5.1);
  box(0.14, 0.55, 2.5, M.tufted, 4.12, 0.73, 5.1);
  box(0.46, 0.05, 2.2, M.wood, 3.2, 0.76, 5.0);
  [4.1, 5.9].forEach((z) => box(0.08, 0.74, 0.08, M.matte, 3.2, 0.37, z));
  cyl(0.04, 0.05, 0.16, M.gel, 3.2, 0.87, 4.7, 10);

  // ---- right wall past the bar: guitar, lamp, screen, posters, booths ----
  const onRight = (name, w, h, y, z) => {
    box(0.03, h + 0.04, w + 0.04, M.matte, ROOM.xR - 0.02, y, z);
    plane(w, h, tint(name), ROOM.xR - 0.042, y, z, -Math.PI / 2);
  };
  onRight('guitar', 0.45, 0.9, 1.95, -1.85);
  const lamp = cyl(0.17, 0.17, 0.05, lit(null, { color: 0xeafff4 }), ROOM.xR - 0.05, 2.35, -3.0, 24);
  lamp.rotation.z = Math.PI / 2;
  halo(0xbfffe6, 1.2, 1.2, ROOM.xR - 0.09, 2.35, -3.0, -Math.PI / 2, 0.55);
  onRight('tv-wall', 0.86, 0.45, 2.45, -4.0);
  onRight('p5', 0.34, 0.66, 1.78, -2.75);
  onRight('p4', 0.3, 0.6, 2.02, -3.65);
  onRight('p3', 0.27, 0.55, 1.72, -4.65);
  onRight('p2', 0.24, 0.55, 1.55, -5.65);
  onRight('p1', 0.24, 0.5, 1.95, -6.4);
  onRight('clock', 0.36, 0.36, 2.45, -5.35);
  onRight('nirvana', 0.3, 1.6, 1.95, -8.1);
  box(0.22, 0.27, 0.85, M.white, 4.09, 2.62, -6.9);
  [-2.3, -4.2, -6.1, -8.0].forEach((z, i) => {
    box(1.35, 1.15, 0.16, M.matte, 3.52, 0.575, z);
    [1, -1].forEach((side) => {
      if ((i === 0 && side === 1) || (i === 3 && side === -1)) return;
      box(1.3, 0.72, 0.05, M.tufted, 3.52, 0.78, z + side * 0.105);
      box(1.3, 0.42, 0.42, M.red, 3.52, 0.21, z + side * 0.3);
    });
    box(0.05, 1.16, 0.18, M.red, 2.83, 0.58, z);
    shade(3.5, z, 1.7);
  });
  [-3.25, -5.15, -7.05].forEach((z) => {
    box(1.0, 0.05, 0.6, M.dark, 3.55, 0.77, z);
    box(0.07, 0.75, 0.07, M.matte, 3.55, 0.375, z);
    cyl(0.035, 0.045, 0.17, M.gel, 3.6, 0.88, z, 10);
  });

  // ---- stage, neon, drum kit ----
  box(4.6, 0.24, 1.9, std(0x231a2c, 0.5), -0.35, 0.12, -8.05);
  plane(4.6, 2.76, std(0x14222a, 0.85), -0.35, 1.62, ROOM.zB + 0.012);
  plane(1.55, 0.97, additive(photo('moe-stage')), -0.45, 2.0, ROOM.zB + 0.05);
  halo(0xffd21a, 2.8, 1.8, -0.45, 2.0, ROOM.zB + 0.04, 0, 0.2);
  halo(0x9a28ff, 4.2, 2.2, -0.45, 0.75, ROOM.zB + 0.03, 0, 0.5);
  floorGlow(0xa128ff, 3.6, 2.4, -0.45, -7.9, 0.55, 0.252);
  box(0.85, 2.15, 0.05, std(0x123a38, 0.6), 2.3, 1.07, ROOM.zB + 0.03);
  box(0.95, 2.22, 0.03, std(0x5a1a18, 0.6), 2.3, 1.11, ROOM.zB + 0.02);
  const badge = paint(128, 64, (g) => {
    g.fillStyle = '#b9b9c0'; g.font = 'italic 700 34px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('Peavey', 64, 32);
  });
  [-2.35, 1.6].forEach((x) => {
    box(0.55, 1.75, 0.45, M.matte, x, 1.1, -8.55);
    plane(0.34, 0.17, lit(badge, { transparent: true }), x, 1.6, -8.32);
    shade(x, -8.4, 1.0, 0.245);
  });
  box(0.55, 0.14, 0.3, M.vinyl, -1.75, 1.15, -8.7);
  box(0.5, 0.45, 0.35, M.matte, -1.75, 0.47, -8.6);
  {
    const shell = std(0x7a2090, 0.22, { metalness: 0.45, emissive: 0x3a0a60 });
    const skin = paint(256, 256, (g) => {
      g.fillStyle = '#6a2a9a'; g.fillRect(0, 0, 256, 256);
      g.fillStyle = '#f3e8ff'; g.font = 'italic 700 60px serif'; g.textAlign = 'center'; g.fillText('Pearl', 128, 82);
      g.fillStyle = '#12001c'; g.beginPath(); g.arc(88, 168, 26, 0, 7); g.fill();
    });
    const drum = (r, len, x, y, z, tilt) => {
      const m = add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 28), [shell, M.white, shell]), x, y, z);
      m.rotation.x = tilt;
      cyl(r + 0.012, r + 0.012, 0.025, M.chrome, 0, len / 2 - 0.012, 0, 28, m);
      // the hoop is a ring of chrome under the skin, so keep the skin on top
      m.children[0].position.y -= 0.014;
      return m;
    };
    drum(0.34, 0.4, -0.45, 0.6, -8.0, Math.PI / 2);
    add(new THREE.Mesh(new THREE.CircleGeometry(0.31, 40), lit(skin)), -0.45, 0.6, -7.785);
    drum(0.18, 0.22, -0.68, 1.12, -8.1, 0.5);
    drum(0.19, 0.24, -0.22, 1.14, -8.1, 0.5);
    drum(0.25, 0.4, 0.22, 0.66, -7.95, 0.08);
    drum(0.19, 0.14, -0.98, 0.82, -7.95, 0.12);
    [[-1.15, 1.4, -8.0], [0.55, 1.48, -8.15], [0.4, 1.25, -7.85]].forEach(([x, y, z]) => {
      cyl(0.27, 0.27, 0.012, M.brass, x, y, z, 28).rotation.x = 0.18;
      cyl(0.015, 0.015, y - 0.24, M.chrome, x, (y + 0.24) / 2, z, 8);
    });
    [[-0.98, -7.95, 0.52], [-0.82, -8.1, 0.8]].forEach(([x, z, h]) => cyl(0.015, 0.02, h, M.chrome, x, 0.24 + h / 2, z, 8));
  }
  // grey brick column with the lit sign, left of the stage
  box(0.9, ROOM.h, 0.5, std(0xffffff, 0.9, { map: bricks([0.9, 3], [92, 84, 92]) }), -3.15, ROOM.h / 2, -8.7);
  box(0.42, 0.18, 0.06, lit(null, { color: 0xff3a2a }), -3.1, 2.3, -8.42);
  halo(0xff3a5a, 1.2, 0.8, -3.1, 2.3, -8.38, 0, 0.55);
  box(0.55, 1.9, 0.35, M.matte, -3.1, 0.95, -8.2);
  // red bench by the stage and along the left wall
  box(0.75, 0.45, 0.95, M.red, -3.2, 0.225, -5.85);
  box(0.75, 0.62, 0.18, M.tufted, -3.2, 0.76, -6.24);
  shade(-3.2, -5.85, 1.5);

  // lighting truss and spot cans over the stage
  box(3.8, 0.05, 0.05, M.chrome, -0.5, 2.82, -7.0);
  [-2.1, -1.55, -1.0, 0.1, 0.65, 1.2].forEach((x, i) => {
    cyl(0.07, 0.09, 0.18, M.matte, x, 2.71, -7.0, 12).rotation.x = -0.5;
    halo([0xff2a3a, 0xa040ff][i % 2], 0.22, 0.22, x, 2.66, -6.9, 0, 0.8);
  });

  // ---- ceiling: conduits, panels, fans ----
  const tube = std(0xd8d2bc, 0.6, { emissive: 0x3a3424 });
  [[-1.35, -1.0, 13], [1.55, -3.0, 10]].forEach(([x, z, len]) => box(0.03, 0.03, len, tube, x, ROOM.h - 0.02, z));
  [2.4, -4.6].forEach((z) => box(5.4, 0.03, 0.03, tube, 0.2, ROOM.h - 0.025, z));
  [[0.9, 1.7], [-0.9, -3.3], [0.4, 4.9]].forEach(([x, z]) => box(0.34, 0.05, 0.34, lit(null, { color: 0xfff0c0 }), x, ROOM.h - 0.03, z));
  const fans = [[0.3, 3.6], [1.9, 0.6], [-0.2, -3.9]].map(([x, z], i) => {
    cyl(0.02, 0.02, 0.25, M.white, x, ROOM.h - 0.12, z, 8);
    const g = new THREE.Group();
    g.position.set(x, ROOM.h - 0.27, z);
    g.rotation.y = i * 0.7;
    scene.add(g);
    cyl(0.12, 0.09, 0.09, M.white, 0, 0, 0, 20, g);
    for (let k = 0; k < 3; k++) {
      const arm = new THREE.Group();
      arm.rotation.y = (k * Math.PI * 2) / 3;
      g.add(arm);
      box(0.66, 0.012, 0.13, M.white, 0.42, 0, 0, arm);
    }
    return g;
  });

  // ---- bar stools: red seats on chrome ----
  const lathe = (pts, seg = 24) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
  const stools = [...STOOL_Z.map((z) => [1.72, z]), [2.3, -1.85]];
  const at = (y, list = stools) => list.map(([x, z]) => [x, y, z]);
  copies(lathe([[0, 0], [0.17, 0], [0.19, 0.03], [0.18, 0.07], [0.13, 0.09], [0, 0.095]]), M.red, at(0.74));
  copies(new THREE.TorusGeometry(0.175, 0.016, 8, 28).rotateX(Math.PI / 2), M.chrome, at(0.75));
  const legs = [];
  stools.forEach(([x, z]) => [0, 1, 2, 3].forEach((k) => {
    const a = k * (Math.PI / 2) + Math.PI / 4;
    legs.push([x + Math.cos(a) * 0.155, 0.375, z + Math.sin(a) * 0.155, -Math.sin(a) * 0.08, 0, Math.cos(a) * 0.08]);
  }));
  copies(new THREE.CylinderGeometry(0.017, 0.017, 0.75, 8), M.chrome, legs);
  copies(new THREE.TorusGeometry(0.19, 0.014, 8, 28).rotateX(Math.PI / 2), M.chrome, at(0.26));
  stools.forEach(([x, z]) => shade(x, z, 0.6));

  // ---- tables, ottomans and what sits on them ----
  const tables = await loadTables();
  const bookable = new Map();          // table id → { table, top }
  const targets = [];
  const numberOf = (label, word) => Number((String(label || '').match(new RegExp(`${word}\\s*(\\d+)`, 'i')) || [])[1]);

  const tentMat = (text) => lit(paint(128, 176, (g, w, h) => {
    g.fillStyle = '#eeeae0'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1c2440'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${text.length > 1 ? 82 : 112}px "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive`;
    g.fillText(text, w / 2, h / 2 + 6);
  }), { side: THREE.DoubleSide, color: 0xdddddd });

  function hitBox(table, w, h, d, x, y, z, top) {
    const hit = box(w, h, d, M.matte, x, y, z);
    hit.visible = false;                 // only there to be tapped
    hit.userData.entry = { table, top };
    bookable.set(table.id, hit.userData.entry);
    targets.push(hit);
  }

  const parts = { leg: [], rail: [], ottoman: [], gel: [], pump: [], ash: [] };
  // a folding table with its bottle and ashtray, turned `ry` about its centre
  function setTable(x, z, ry, stools) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const to = (dx, y, dz) => [x + dx * c + dz * s, y, z - dx * s + dz * c];
    const top = box(0.72, 0.05, 0.72, M.wood.clone(), x, 0.76, z);
    top.rotation.y = ry;
    [-0.29, 0.29].forEach((dz) => {
      parts.leg.push([...to(0, 0.37, dz), 0, ry, 0.62], [...to(0, 0.37, dz), 0, ry, -0.62]);
    });
    parts.rail.push([...to(-0.26, 0.1, 0), 0, ry], [...to(0.26, 0.1, 0), 0, ry]);
    stools.forEach(([dx, dz]) => {
      const p = to(dx, 0, dz);
      parts.ottoman.push(p);
      shade(p[0], p[2], 0.62);
    });
    parts.gel.push(to(-0.14, 0.785, 0.01));
    parts.pump.push([...to(-0.14, 0.99, 0.01), 0, ry]);
    parts.ash.push([...to(0.2, 0.8, 0.1), 0, rnd(), 0]);
    shade(x, z, 1.1);
    return top;
  }

  Object.entries(TABLE_SPOTS).forEach(([n, [x, z]]) => {
    const top = setTable(x, z, 0, [[-0.5, 0.05], [0.5, -0.05], [0.05, -0.55], [-0.05, 0.55]]);
    plane(0.13, 0.18, tentMat(n), x + 0.04, 0.875, z - 0.02, 0.15);
    const table = tables.find((t) => numberOf(t.label, 'mesa') === Number(n));
    if (table) hitBox(table, 0.86, 0.45, 0.86, x, 0.88, z, top);
  });
  // the two regular tables by the mural, a stool between them and one at each end
  setTable(...onMural(-0.65, 0.55), MURAL.ry, [[-0.6, -0.1], [0.65, -0.1]]);
  setTable(...onMural(0.65, 0.55), MURAL.ry, [[0.6, -0.1]]);
  copies(new THREE.BoxGeometry(0.05, 0.92, 0.045), M.legs, parts.leg);
  copies(new THREE.BoxGeometry(0.045, 0.045, 0.62), M.legs, parts.rail);
  copies(lathe([[0, 0], [0.18, 0], [0.2, 0.03], [0.2, 0.43], [0.17, 0.47], [0, 0.485]]), M.vinyl, parts.ottoman);
  copies(lathe([[0, 0], [0.038, 0], [0.04, 0.13], [0.018, 0.17], [0, 0.17]], 14), M.gel, parts.gel);
  copies(new THREE.BoxGeometry(0.05, 0.05, 0.018), M.pump, parts.pump);
  copies(lathe([[0, 0], [0.04, 0], [0.065, 0.035], [0.05, 0.035], [0.03, 0.012], [0, 0.012]], 5), M.ash, parts.ash);

  // the two bookable places at the counter
  Object.entries(BARRA_STOOLS).forEach(([n, i]) => {
    const table = tables.find((t) => numberOf(t.label, 'barra') === Number(n));
    if (!table) return;
    const z = STOOL_Z[i];
    const top = box(0.3, 0.012, 0.3, std(0x3a2a18, 0.4), 2.18, 1.142, z);
    plane(0.13, 0.17, tentMat(`B${n}`), 2.2, 1.23, z, -Math.PI / 2);
    hitBox(table, 0.75, 0.75, 0.6, 1.9, 0.95, z, top);
  });
  copies(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadeTex, transparent: true, depthWrite: false }), shadows);

  // gold = already apartada tonight; brighter gold = under the pointer
  let hovered = null;
  function repaint() {
    bookable.forEach((entry) => {
      const reserved = Number(entry.table.reservedTonight) > 0;
      const hot = entry === hovered;
      entry.top.material.color.setHex(reserved ? 0xffd23a : 0xffffff);
      entry.top.material.emissive.setHex(hot ? 0x8a6400 : reserved ? 0xa87c00 : 0x000000);
    });
    dirty = true;
  }
  repaint();

  // After a booking lands, re-read the room so the just-apartada table turns
  // gold without a reload.
  onTablesChanged = async () => {
    const byId = new Map((await loadTables()).map((t) => [t.id, t]));
    bookable.forEach((entry, id) => { if (byId.has(id)) entry.table = byId.get(id); });
    repaint();
  };

  // ---- the visitor: position, heading, walking ----
  const pos = { x: VIEWS.entrada.x, z: VIEWS.entrada.z };
  let yaw = VIEWS.entrada.yaw, pitch = VIEWS.entrada.pitch;
  let goalYaw = yaw, goalPitch = pitch, zoom = 1, path = [], speed = 0;
  const WALK = 3.0;

  const marker = new THREE.Mesh(new THREE.RingGeometry(0.13, 0.18, 32), lit(null, { color: 0xffd60a, transparent: true, opacity: 0.9, depthWrite: false }));
  marker.rotation.x = -Math.PI / 2;
  marker.visible = false;
  scene.add(marker);

  function walkTo(to, look) {
    if (reduced.matches) { pos.x = to.x; pos.z = to.z; path = []; } else path = route(pos, { x: to.x, z: to.z });
    if (look) {
      // turn the short way round
      goalYaw = yaw + Math.atan2(Math.sin(look.yaw - yaw), Math.cos(look.yaw - yaw));
      goalPitch = look.pitch;
      if (reduced.matches) { yaw = goalYaw; pitch = goalPitch; }
    }
    dirty = true;
  }
  function stop() { path = []; marker.visible = false; }

  // ---- overlay controls ----
  const wrap = container.closest('.bar3d-wrap') || container;
  const nav = document.createElement('div');
  nav.className = 'bar3d-nav';
  nav.setAttribute('role', 'group');
  nav.setAttribute('aria-label', 'Recorrer el bar');
  const button = (parent, text, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.addEventListener('click', onClick);
    parent.appendChild(b);
    return b;
  };
  Object.values(VIEWS).forEach((v) => button(nav, v.label, () => { marker.visible = false; zoom = 1; applyFov(); walkTo(v, v); }));
  const fullBtn = button(nav, 'Pantalla completa', () => setFull(!wrap.classList.contains('bar3d-full')));
  wrap.appendChild(nav);

  // booking without walking the room: works with a keyboard or a screen reader
  const list = document.createElement('div');
  list.className = 'bar3d-list';
  list.innerHTML = '<span>O elige directo:</span>';
  tables.forEach((t) => button(list, t.label, () => openReservation(bookable.get(t.id)?.table || t)));
  wrap.after(list);

  function setFull(on) {
    wrap.classList.toggle('bar3d-full', on);
    document.documentElement.style.overflow = on ? 'hidden' : '';
    el.style.touchAction = on ? 'none' : 'pan-y';
    fullBtn.textContent = on ? 'Salir' : 'Pantalla completa';
    resize();
  }
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && wrap.classList.contains('bar3d-full') && !document.querySelector('.rsv-overlay')) setFull(false);
  });

  // ---- pointer: drag to look, tap to walk or reserve, pinch to zoom ----
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const fingers = new Map();
  let tap = null, pinch = 0;

  function cast(e, objects) {
    const r = el.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    camera.updateMatrixWorld();
    ray.setFromCamera(ndc, camera);
    return ray.intersectObjects(objects, false)[0];
  }
  const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };

  el.style.cursor = 'grab';
  el.style.touchAction = 'pan-y';        // vertical swipes keep scrolling the page
  el.tabIndex = 0;
  el.setAttribute('aria-label', 'Vista 3D del bar. Flechas o W A S D para caminar.');
  el.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    el.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    tap = fingers.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
    if (fingers.size === 2) pinch = spread();
  });
  el.addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId);
    if (!f) {
      if (e.pointerType !== 'mouse') return;
      const next = cast(e, targets)?.object.userData.entry || null;
      if (next !== hovered) { hovered = next; repaint(); }
      el.style.cursor = next ? 'pointer' : 'grab';
      return;
    }
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    f.x = e.clientX; f.y = e.clientY;
    if (fingers.size === 2) {
      const d = spread();
      if (pinch && d) { zoom = Math.min(1.8, Math.max(0.85, zoom * (d / pinch))); applyFov(); }
      pinch = d;
      return;
    }
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 8) tap = null;
    if (tap) return;
    el.style.cursor = 'grabbing';
    const k = (camera.fov * Math.PI) / 180 / el.clientHeight;   // the room follows the finger
    goalYaw += dx * k * 1.2;
    goalPitch = Math.min(0.45, Math.max(-0.7, goalPitch + dy * k));
    dirty = true;
  });
  function release(e) {
    if (!fingers.delete(e.pointerId)) return;
    pinch = 0;
    el.style.cursor = 'grab';
    const t = tap;
    tap = null;
    if (e.type !== 'pointerup' || !t || performance.now() - t.t > 700) return;
    el.focus({ preventScroll: true });
    const table = cast(e, targets)?.object.userData.entry;
    if (table) { stop(); openReservation(table.table); return; }
    const hit = cast(e, [floor]);
    if (!hit || blocked(hit.point.x, hit.point.z)) return;
    marker.position.set(hit.point.x, 0.02, hit.point.z);
    marker.visible = true;
    walkTo(hit.point);
  }
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  // the wheel belongs to the page unless the bar fills the screen (or Ctrl is held)
  el.addEventListener('wheel', (e) => {
    if (!wrap.classList.contains('bar3d-full') && !e.ctrlKey) return;
    e.preventDefault();
    zoom = Math.min(1.8, Math.max(0.85, zoom * Math.exp(-e.deltaY * 0.0015)));
    applyFov();
  }, { passive: false });

  const held = new Set();               // walking buttons currently pressed
  const WALK_CODES = { KeyW: [1, 0], ArrowUp: [1, 0], KeyS: [-1, 0], ArrowDown: [-1, 0], KeyA: [0, -1], KeyD: [0, 1] };
  const TURN_CODES = { ArrowLeft: 1, ArrowRight: -1 };
  el.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!(e.code in WALK_CODES) && !(e.code in TURN_CODES)) return;
    e.preventDefault();
    held.add(e.code);
    stop();
  });
  el.addEventListener('keyup', (e) => held.delete(e.code));
  el.addEventListener('blur', () => held.clear());

  function step(dx, dz) {
    if (!blocked(pos.x + dx, pos.z + dz)) { pos.x += dx; pos.z += dz; }
    else if (!blocked(pos.x + dx, pos.z)) pos.x += dx;      // slide along walls
    else if (!blocked(pos.x, pos.z + dz)) pos.z += dz;
  }
  function move(dt) {
    let moving = false;
    held.forEach((code) => {
      moving = true;
      if (code in TURN_CODES) { goalYaw += TURN_CODES[code] * dt * 1.8; return; }
      const [f, s] = WALK_CODES[code];
      step((-Math.sin(yaw) * f + Math.cos(yaw) * s) * WALK * 0.75 * dt, (-Math.cos(yaw) * f - Math.sin(yaw) * s) * WALK * 0.75 * dt);
    });
    if (path.length) {
      let left = 0, prev = pos;
      path.forEach((p) => { left += Math.hypot(p.x - prev.x, p.z - prev.z); prev = p; });
      // ease in, then ease out over the last metre
      speed = Math.min(speed + dt * 7, WALK, 0.35 + left * 2.6);
      let travel = speed * dt;
      while (path.length && travel > 0) {
        const d = Math.hypot(path[0].x - pos.x, path[0].z - pos.z);
        if (d <= travel) { pos.x = path[0].x; pos.z = path[0].z; travel -= d; path.shift(); continue; }
        pos.x += ((path[0].x - pos.x) / d) * travel;
        pos.z += ((path[0].z - pos.z) / d) * travel;
        travel = 0;
      }
      moving = true;
    } else {
      speed = 0;
      if (marker.visible) { marker.visible = false; moving = true; }
    }
    const k = 1 - Math.exp(-dt * (path.length ? 4.5 : 14));
    if (Math.abs(goalYaw - yaw) > 1e-4 || Math.abs(goalPitch - pitch) > 1e-4) {
      yaw += (goalYaw - yaw) * k;
      pitch += (goalPitch - pitch) * k;
      moving = true;
    }
    return moving;
  }

  // ---- resize + render loop ----
  function applyFov() {
    // keep a wide horizontal view, so portrait phones still see the room
    const across = (2 * Math.atan(Math.tan((92 * Math.PI) / 360) / camera.aspect) * 180) / Math.PI;
    camera.fov = Math.min(84, Math.max(52, across)) / zoom;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;               // hidden / not laid out yet — keep last size
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    applyFov();
  }
  el.style.width = '100%';
  el.style.height = '100%';
  el.style.display = 'block';
  if (window.ResizeObserver) new ResizeObserver(resize).observe(container);
  else window.addEventListener('resize', resize);
  resize();

  let onScreen = true, last = performance.now(), slow = 0;
  new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; dirty = true; }).observe(container);
  el.addEventListener('webglcontextlost', (e) => e.preventDefault());
  el.addEventListener('webglcontextrestored', () => { dirty = true; });

  renderer.setAnimationLoop((now) => {
    const raw = (now - last) / 1000;
    const dt = Math.min(0.05, Math.max(0, raw));
    last = now;
    if (!onScreen) return;
    const moving = move(dt);
    const animate = !reduced.matches;
    if (animate) {
      fans.forEach((f, i) => { f.rotation.y += dt * (3.2 + i * 0.4); });
      stageLight.intensity = 12 + Math.sin(now * 0.0014) * 2.5;
    }
    if (!animate && !moving && !dirty) return;
    dirty = false;
    camera.position.set(pos.x, EYE, pos.z);
    camera.rotation.set(pitch, yaw, 0);
    renderer.render(scene, camera);
    // a phone that can't keep up trades sharpness for smoothness, once
    if (animate && pixelRatio > 1 && raw < 0.5) {
      slow = raw > 0.028 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 90) { pixelRatio = 1; renderer.setPixelRatio(1); resize(); }
    }
  });
}

async function loadTables() {
  try {
    const r = await fetch(`${API_BASE}/tables?venueSlug=${VENUE_SLUG}`);
    if (!r.ok) throw new Error('bad status');
    const data = await r.json();
    if (Array.isArray(data.tables) && data.tables.length) return data.tables;
    throw new Error('empty');
  } catch {
    return FALLBACK_TABLES;
  }
}

// Wired by initBarScene so a successful booking can repaint the room.
let onTablesChanged = null;

// ---- reservation modal ----
function openReservation(table) {
  closeModal();
  const overlay = document.createElement('div');
  overlay.className = 'rsv-overlay';
  const apartada = Number(table.reservedTonight) > 0;
  overlay.innerHTML = `
    <div class="rsv-card" role="dialog" aria-modal="true" aria-label="${apartada ? 'Mesa apartada' : 'Reservar mesa'}">
      <button class="rsv-close" aria-label="Cerrar">✕</button>
      <div class="rsv-kicker">MOE TABERNA · RESERVA</div>
      <h3 class="rsv-title">${escapeHtml(table.label)}</h3>
      ${apartada ? `
        <p class="rsv-sub">Esta mesa ya está apartada para esta noche. Tocá otra mesa y armá tu plan. 🤘</p>
        <div class="rsv-taken"><span class="rsv-dot"></span> APARTADA ESTA NOCHE</div>
      ` : `
        <p class="rsv-sub">Aparta tu mesa para la noche de open mic. Te confirmamos por el bar.</p>
        <form class="rsv-form">
          <label>Nombre<input name="name" required minlength="2" maxlength="80" placeholder="Tu nombre" /></label>
          <label>Teléfono (opcional)<input name="phone" maxlength="30" placeholder="+591 ..." /></label>
          <div class="rsv-row">
            <label>Personas<input name="partySize" type="number" min="1" max="20" value="2" required /></label>
            <label>Noche
              <select name="slot">
                <option value="miercoles">Miércoles</option>
                <option value="jueves">Jueves</option>
              </select>
            </label>
          </div>
          <button class="rsv-submit" type="submit">Reservar mesa 🍺</button>
          <div class="rsv-msg" role="status"></div>
        </form>
      `}
    </div>`;
  document.body.appendChild(overlay);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });
  overlay.querySelector('.rsv-close').addEventListener('click', closeModal);

  const form = overlay.querySelector('form');
  if (!form) return; // an apartada table has nothing left to book

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = form.querySelector('.rsv-msg');
    const submit = form.querySelector('.rsv-submit');
    const body = {
      name: form.name.value.trim(),
      phone: form.phone.value.trim() || undefined,
      partySize: Number(form.partySize.value) || 2,
      slot: form.slot.value,
    };
    submit.disabled = true;
    msg.textContent = 'Enviando…';
    try {
      const r = await fetch(`${API_BASE}/tables/${table.id}/reservations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        // The API's refusal (someone beat them to it, or the table closed)
        // is the message worth showing — not a generic failure.
        let apiError = '';
        try { apiError = (await r.json())?.error || ''; } catch { /* non-JSON error body */ }
        throw new Error(apiError);
      }
      msg.textContent = `¡Listo! ${table.label} apartada para ${body.name}. Nos vemos el ${body.slot}. 🤘`;
      msg.classList.add('ok');
      onTablesChanged?.();
    } catch (err) {
      msg.textContent = err?.message || 'No pudimos enviarla. Escanea el QR de tu mesa o intenta de nuevo.';
      msg.classList.add('err');
    } finally {
      submit.disabled = false;
    }
  });
}
function closeModal() { document.querySelector('.rsv-overlay')?.remove(); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// Auto-init when the container exists.
const boot = () => {
  const c = document.getElementById('bar3d');
  if (!c) return;
  const io = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    io.disconnect();
    initBarScene(c).catch((err) => { c.innerHTML = '<div class="bar3d-fallback">Tu navegador no pudo cargar el 3D del bar.</div>'; console.error(err); });
  }, { rootMargin: '400px' });
  io.observe(c);
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

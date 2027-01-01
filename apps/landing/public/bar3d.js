// Walkable 3D recreation of Moe Taberna for the landing page, built on the
// vendored three.js module. The floor plan follows the owner's drawing; the
// finishes and signs come from photos and a video of the bar (./assets/bar3d,
// the v-* files are cut from the photos).
//
// Metres. +z is the entrance, -z the stage; facing the stage, +x is your right.
//
//   x-  ┌ WC ┐                      ┌── sofa nook ──┐
//       │    └─╲ Moe sofa           │   (mural)     └ door
//       │ face  ╲_______ 2 tables __╱                  │
//       │ stage    7    6    5    4       3    2    1  │
//       └door   3 double sofas (pipe wall)   ═══ bar ══│
//   x+  └──────────────────────────────────────────────┘
//
// A guideline of arrows on the floor runs down the aisles: a tap on or beside it
// always walks, never books, so moving around can't open a table by mistake.
//
// Controls: drag to look, tap the line, the floor or the map to walk (WASD / arrows, the
// on-screen arrows, or the thumb stick on touch screens), pinch or +/- to zoom,
// click a table or its number to reserve it. The page keeps scrolling over the
// canvas; full screen takes every gesture.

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
  ...[9, 10, 11, 12, 13, 14, 15].map((n) => ({ id: `local-m${n}`, label: `Mesa ${n}` })),
  ...[1, 2, 3, 4, 5].map((n) => ({ id: `local-s${n}`, label: `Sofá ${n}` })),
];

// Which table in the drawing carries each reservation number: [x, z].
const TABLE_SPOTS = {
  1: [-1.4, 6.0], 2: [-1.4, 4.15], 3: [-1.4, 2.3],        // big tables facing the bar
  4: [-0.55, -0.55], 5: [-0.55, -1.98], 6: [-0.55, -3.38], 7: [-0.55, -5.05], // middle row
  8: [2.7, -0.62],                                           // double sofa nearest the bar
};
// Three sets of double sofas, a table in the middle of each. There is a gap to
// the bar and a small one to the stage; the backoffice door is in that corner.
// A second lane of four, between the numbered middle row and the double sofas.
const SECOND_ROW = [-0.55, -1.98, -3.38, -5.05].map((z) => [0.95, z]);
// The first table of each lane, right in front of the stage, is a long one for six.
const LONG_Z = -5.05;
const LONG = {
  w: 0.66, d: 1.3,
  wooden: [[-0.5, -0.3], [-0.5, 0.3], [0.5, -0.3], [0.5, 0.3], [0, -0.8], [0, 0.8]],
};
const BOOTH_BACKS = [-5.42, -3.5, -1.58, 0.34];
const BOOTH_TABLES = [[2.7, -2.54], [2.7, -4.46]];   // plus Mesa 8
const SMALL_TABLES = [[-2.45, -2.8], [-2.45, -1.35]];             // along the quilted wall
const CORNER_TABLE = [-2.81, 0.27];       // up against the slanted tinsel wall
const CORNER_TURN = Math.atan2(0.95, 0.55); // square to that wall
const STOOL_Z = [2.55, 3.25, 3.95, 4.65, 5.35, 6.05, 6.75];
const BARRA_STOOLS = { 1: 1, 2: 4 };     // "Barra N" → index into STOOL_Z

// The sofa nook: its back wall, its opening onto the room, and the two side
// walls, flush against the couch.
// "Mesa 4" → 4, "Barra 1" → B1, "Sofá 2" → S2
const codeOf = (label) => (/barra/i.test(label) ? 'B' : /sof/i.test(label) ? 'S' : '') + (String(label).match(/\d+/)?.[0] || '');
const NOOK = { back: -4.85, front: -3.4, z0: 1.45, z1: 4.75 };

const H = 3.0;
const EYE = 1.62;
const BODY = 0.2;                        // how close a visitor gets to anything

// The walls, going round the room (from the drawing). The door wall is DE→A.
const OUTLINE = [
  [NOOK.front, 7.6], [3.5, 7.6],         // entrance end
  [3.5, -7.5],                           // pipe wall
  [-5.0, -7.5],                          // behind the stage
  [-5.0, -5.6],                          // face mural
  [-2.85, -3.9],                         // Moe sofa
  [-2.85, -0.5],                         // quilted wall
  [NOOK.front, 0.45],                    // the wall slants out, then the nook
  [NOOK.front, NOOK.z0], [NOOK.back, NOOK.z0], [NOOK.back, NOOK.z1], [NOOK.front, NOOK.z1],  // sofa nook, then the door
];

// The sofa under the Moe sign runs along the slanted wall.
const SOFA = (() => {
  const a = [-5.0, -5.6], b = [-2.85, -3.9];
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
  const along = [dx / len, dz / len];
  let out = [along[1], -along[0]];       // the side that faces into the room
  if (out[0] < 0) out = [-out[0], -out[1]];
  return { mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], along, out, len };
})();
const onSofa = (u, v) => [SOFA.mid[0] + SOFA.along[0] * u + SOFA.out[0] * v, SOFA.mid[1] + SOFA.along[1] * u + SOFA.out[1] * v];
// The couch fills its wall, from the corner by the mural to the column, with a
// short wall closing each end.
const COUCH = (() => {
  const from = -SOFA.len / 2 + 0.08, to = 1.12;
  return { from, to, mid: (from + to) / 2, len: to - from };
})();

// Named spots the buttons glide to: position and the point looked at.
const view = (label, x, z, tx, tz, pitch) => ({ label, x, z, yaw: Math.atan2(x - tx, z - tz), pitch });
const VIEWS = {
  entrada: view('Entrada', -2.3, 6.9, 0.1, -1.0, -0.13),
  barra: view('Barra', -2.3, 5.0, 1.8, 3.2, -0.1),
  mesas: view('Mesas', -1.7, 1.2, 1.2, -3.6, -0.2),
  sofas: view('Sofás', -1.45, -5.8, -3.9, -4.4, -0.18),
  escenario: view('Escenario', 0.2, 1.0, 0.2, -7.0, -0.12),
};

// ---- where a visitor can stand ----
function insideRoom(x, z) {
  let inside = false;
  for (let i = 0, j = OUTLINE.length - 1; i < OUTLINE.length; j = i++) {
    const [xi, zi] = OUTLINE[i], [xj, zj] = OUTLINE[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
const nearWall = (x, z) => OUTLINE.some(([ax, az], i) => {
  const [bx, bz] = OUTLINE[(i + 1) % OUTLINE.length];
  const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
  return Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t) < BODY;
});
// Solid furniture: [x0, x1, z0, z1].
const BLOCKS = [
  [0.45, 3.5, 2.0, 7.6],                 // bar stools, counter and back bar
  [2.0, 3.5, -5.49, 0.41],               // double sofas
  ...[-0.55, 0.95].map((x) => [x - 0.45, x + 0.45, LONG_Z - 0.85, LONG_Z + 0.85]),   // long tables
  [2.1, 3.5, 1.35, 2.0],                 // pillar at the end of the bar
  [-1.8, 2.36, -7.5, -6.05],             // stage
  [-4.85, -4.2, 1.45, 4.75],             // sofa in the nook
  [-4.2, -3.4, 1.45, 2.0], [-4.2, -3.4, 4.2, 4.75],
  [-4.13, -3.47, 2.3, 3.9],              // long table
];
// Tables with their stools: [x, z, radius].
const ROUNDS = [
  ...Object.entries(TABLE_SPOTS).filter(([n]) => n !== '7' && n !== '8').map(([n, p]) => [...p, n < 4 ? 0.6 : 0.52]),
  ...SECOND_ROW.filter(([, z]) => z !== LONG_Z).map((p) => [...p, 0.52]),
  ...SMALL_TABLES.map((p) => [...p, 0.45]),
  [...CORNER_TABLE, 0.48],
  [-4.72, -7.12, 0.4],                   // kegs under the mural
  ...[-0.85, 0, 0.85].map((u) => [...onSofa(COUCH.mid + u, 0.3), 0.6]),
  ...[-0.56, 0.56].map((u) => [...onSofa(COUCH.mid + u, 0.8), 0.42]),
];
function blocked(x, z) {
  return !insideRoom(x, z) || nearWall(x, z)
    || BLOCKS.some(([a, b, c, d]) => x > a - BODY && x < b + BODY && z > c - BODY && z < d + BODY)
    || ROUNDS.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r);
}

// ---- the guideline: walkable lines down the aisles, [x, z] points ----
const GUIDE = [
  [[-2.3, 6.9], [-2.55, 5.2], [-2.55, 2.4], [-1.5, 0.9], [-1.5, -5.5], [-1.45, -5.8]], // quilted wall side, to the stage
  [[-2.3, 6.9], [-0.25, 6.7], [-0.25, 1.3], [-1.5, 0.9]],                               // along the bar
  [[-0.25, 1.3], [1.65, 0.75], [1.65, -5.6]],                                           // between the tables and the sofas
];
const GUIDE_REACH = 0.34;                // a tap this close to the line is a step along it
const GUIDE_STOPS = [[-2.3, 6.9], [-0.25, 4.3], [-2.55, 3.1], [-1.5, 0.9], [-1.5, -2.1], [1.65, -2.5], [-1.45, -5.8]];
const guideSegments = GUIDE.flatMap((line) => line.slice(1).map((b, i) => [line[i], b]));
// The closest spot of the guideline to a point on the floor, and how far it is.
function onGuide(x, z) {
  let best = { x, z, d: Infinity };
  guideSegments.forEach(([[ax, az], [bx, bz]]) => {
    const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
    const px = ax + (bx - ax) * t, pz = az + (bz - az) * t, d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { x: px, z: pz, d };
  });
  return best;
}

// ---- path finding: A* on a small floor grid, then pulled straight ----
const CELL = 0.15, GX = -5.4, GZ = -7.5, COLS = Math.ceil(8.9 / CELL), ROWS = Math.ceil(15.1 / CELL);
let grid = null;
const cellX = (c) => GX + (c + 0.5) * CELL, cellZ = (r) => GZ + (r + 0.5) * CELL;
function freeCells() {
  return (grid ??= Uint8Array.from({ length: COLS * ROWS }, (_, i) => (blocked(cellX(i % COLS), cellZ((i / COLS) | 0)) ? 0 : 1)));
}
function nearestFree(x, z) {
  const free = freeCells();
  let best = -1, dist = Infinity;
  for (let i = 0; i < free.length; i++) {
    if (!free[i]) continue;
    const d = (cellX(i % COLS) - x) ** 2 + (cellZ((i / COLS) | 0) - z) ** 2;
    if (d < dist) { dist = d; best = i; }
  }
  return best;
}
function clearLine(a, b) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.08);
  for (let i = 1; i <= n; i++) {
    if (blocked(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false;
  }
  return true;
}
function route(from, to) {
  if (!blocked(to.x, to.z) && clearLine(from, to)) return [to];
  const free = freeCells();
  const start = nearestFree(from.x, from.z), goal = nearestFree(to.x, to.z);
  const cost = new Float32Array(free.length).fill(Infinity), came = new Int32Array(free.length).fill(-1);
  const h = (i) => Math.hypot((i % COLS) - (goal % COLS), ((i / COLS) | 0) - ((goal / COLS) | 0));
  cost[start] = 0;
  const open = [[h(start), start]];
  while (open.length) {
    let k = 0;
    for (let i = 1; i < open.length; i++) if (open[i][0] < open[k][0]) k = i;
    const [, at] = open.splice(k, 1)[0];
    if (at === goal) break;
    const c = at % COLS, r = (at / COLS) | 0;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const nc = c + dc, nr = r + dr, next = nr * COLS + nc;
        if ((!dr && !dc) || nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS || !free[next]) continue;
        const g = cost[at] + (dr && dc ? 1.414 : 1);
        if (g < cost[next]) { cost[next] = g; came[next] = at; open.push([g + h(next), next]); }
      }
    }
  }
  if (goal !== start && came[goal] < 0) return [];
  const pts = [];
  for (let i = goal; i >= 0; i = came[i]) pts.unshift({ x: cellX(i % COLS), z: cellZ((i / COLS) | 0) });
  if (!blocked(to.x, to.z)) pts.push({ x: to.x, z: to.z });
  // skip every corner that can be cut in a straight line
  const path = [];
  let at = from;
  for (let i = 0; i < pts.length; i++) {
    if (i + 1 < pts.length && clearLine(at, pts[i + 1])) continue;
    path.push(pts[i]);
    at = pts[i];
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
  const lathe = (pts, seg = 24) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
  const shadows = [];
  const shade = (x, z, s, y = 0.006) => shadows.push([x, y, z, -Math.PI / 2, 0, 0, s]);

  // ---- light: warm tungsten, blue over the floor by the stage, green under the bar ----
  scene.add(new THREE.AmbientLight(0x8d8494, 1.25));
  scene.add(new THREE.HemisphereLight(0xfff0d8, 0x20242c, 0.75));
  const point = (color, power, dist, x, y, z) => add(new THREE.PointLight(color, power, dist, 1.8), x, y, z);
  point(0xffd08a, 12, 9, -0.8, 2.6, 5.2);
  point(0xffc47a, 9, 9, 0.2, 2.6, 0.4);
  point(0x2f55ff, 10, 7, 0.2, 2.4, -4.6);
  point(0xffa050, 7, 6, -3.6, 2.3, 3.0);
  point(0x22e070, 5, 4, 0.7, 0.6, 4.4);
  point(0xff3a28, 3, 3.5, -3.3, 2.0, -4.3);
  const stageLight = point(0x2a7bff, 9, 5.5, 0.2, 1.7, -6.3);

  // ---- finishes ----
  const quilt = (repeat) => paint(256, 256, (g, w) => {
    g.fillStyle = '#77733f'; g.fillRect(0, 0, w, w);
    for (let y = 0; y < w; y += 32) { g.fillStyle = 'rgba(20,20,0,0.16)'; g.fillRect(0, y, w, 14); }
    g.strokeStyle = 'rgba(30,28,8,0.75)'; g.lineWidth = 3;
    for (let k = -w; k <= w * 2; k += 64) {
      g.beginPath(); g.moveTo(k, 0); g.lineTo(k + w, w); g.stroke();
      g.beginPath(); g.moveTo(k, 0); g.lineTo(k - w, w); g.stroke();
    }
  }, repeat);
  const greyBrick = [148, 128, 122];
  const floorTex = tiles([1 / 0.6, 1 / 0.6]);
  const plaster = std(0x1d1b1d, 0.9);

  // floor and ceiling take the shape of the room
  const outline = new THREE.Shape(OUTLINE.map(([x, z]) => new THREE.Vector2(x, z)));
  const floor = new THREE.Mesh(new THREE.ShapeGeometry(outline), std(0xffffff, 0.24, { map: floorTex, metalness: 0.05, side: THREE.DoubleSide }));
  floor.rotation.x = Math.PI / 2;
  scene.add(floor);
  const ceiling = new THREE.Mesh(new THREE.ShapeGeometry(outline), std(0x151316, 0.95, { side: THREE.DoubleSide }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = H;
  scene.add(ceiling);

  // each wall gets a frame of its own: u runs along it from its middle, +z points into the room
  const walls = OUTLINE.map(([ax, az], i) => {
    const [bx, bz] = OUTLINE[(i + 1) % OUTLINE.length];
    const len = Math.hypot(bx - ax, bz - az);
    const g = new THREE.Group();
    g.position.set((ax + bx) / 2, 0, (az + bz) / 2);
    let ry = Math.atan2(-(bz - az), bx - ax);
    if (!insideRoom(g.position.x + Math.sin(ry) * 0.05, g.position.z + Math.cos(ry) * 0.05)) ry += Math.PI;
    g.rotation.y = ry;
    scene.add(g);
    // where a world point falls along this wall
    g.u = (x, z) => (x - g.position.x) * Math.cos(ry) - (z - g.position.z) * Math.sin(ry);
    g.len = len;
    plane(len, H, plaster, 0, H / 2, 0, 0, g);
    return g;
  });
  const [doorEnd, pipeWall, stageWall, faceWall, sofaWall, quiltWall, bendWall, nookJamb, nookLeft, nookBack, nookRight, doorWall] = walls;

  const panel = (wall, w, h, mat, u, y, off = 0.012) => plane(w, h, mat, u, y, off, 0, wall);
  const brickBand = (wall, w, u, y = 2.55, h = 0.9) => panel(wall, w, h, std(0xffffff, 0.9, { map: bricks([w, h], greyBrick), emissive: 0x0d0a0a }), u, y, 0.008);
  const quilted = (wall, w, u, y = 1.05, h = 2.1) => panel(wall, w, h, std(0xffffff, 0.5, { map: quilt([w / 0.9, h / 0.9]), emissive: 0x0c0c04 }), u, y, 0.008);
  const rail = (wall, w, u, y) => box(w, 0.09, 0.05, std(0x6a4a1c, 0.5), u, y, 0.03, wall);
  // a picture cut from the photos, hung flat on a wall
  const hang = (wall, name, w, h, u, y, color = 0xd8d8d8, off = 0.03) => panel(wall, w, h, tint(name, color), u, y, off);
  // round metal signs
  const disc = (wall, name, r, u, y, off = 0.04, color = 0xd0d0d0) => add(new THREE.Mesh(new THREE.CircleGeometry(r, 36), tint(name, color)), u, y, off, wall);
  const glow = (wall, color, w, h, u, y, opacity = 0.3, off = 0.035) => panel(wall, w, h, additive(glowTex, color, opacity), u, y, off);
  // a black square column with signs on it
  const pillar = (x, z, w, d) => box(w, H, d, M.matte, x, H / 2, z);

  // ---- Moe sofa wall: brick above, wood panel with the logo, guitar ----
  brickBand(sofaWall, sofaWall.len, 0);
  rail(sofaWall, sofaWall.len, 0, 2.07);
  panel(sofaWall, sofaWall.len, 2.05, std(0xffffff, 0.55, { map: wood([2, 1], '#4a2418', 3), emissive: 0x0e0503 }), 0, 1.025, 0.008);
  hang(sofaWall, 'v-moe', 1.7, 0.76, 0, 1.38, 0xffffff, 0.016);
  hang(sofaWall, 'v-guitar', 0.4, 1.2, 0, 2.3, 0xffffff, 0.06);
  glow(sofaWall, 0xff2a18, 1.0, 1.5, 0, 2.3, 0.35, 0.065);

  // ---- face mural and premium-beer sign ----
  brickBand(faceWall, faceWall.len, 0);
  quilted(faceWall, faceWall.len, 0);
  {
    const u = faceWall.u(-5.0, -6.75);
    hang(faceWall, 'v-face', 1.3, 2.88, u, 1.46, 0xffffff, 0.04);
    disc(faceWall, 'v-premium', 0.24, faceWall.u(-5.0, -5.82), 2.5);
  }

  // ---- quilted wall, column with the Harley and Budweiser signs ----
  brickBand(quiltWall, quiltWall.len, 0);
  quilted(quiltWall, quiltWall.len, 0);
  rail(quiltWall, quiltWall.len, 0, 2.12);
  {
    pillar(-2.83, -3.85, 0.42, 0.42);
    const gas = add(new THREE.Mesh(new THREE.CircleGeometry(0.22, 36), tint('v-gas')), -2.61, 1.78, -3.85);
    gas.rotation.y = Math.PI / 2;
    box(0.2, 0.44, 0.36, std(0x8a1014, 0.4, { emissive: 0x3a0406 }), -2.52, 2.5, -3.85);
    plane(0.36, 0.44, tint('v-bud', 0xffffff), -2.41, 2.5, -3.85, Math.PI / 2);
  }
  // split air conditioner, then the column with the screens
  box(0.22, 0.3, 1.1, M.white, -2.72, 2.55, -2.3);
  pillar(-2.86, -0.5, 0.38, 0.5);
  box(0.07, 0.56, 0.82, M.matte, -2.6, 2.5, -0.5);
  plane(0.76, 0.5, tint('v-tv', 0xffffff), -2.55, 2.5, -0.5, Math.PI / 2);
  box(0.03, 0.66, 0.4, M.matte, -2.65, 1.75, -0.5);
  plane(0.34, 0.6, lit(null, { color: 0xdfeeff }), -2.62, 1.75, -0.5, Math.PI / 2);
  {
    const harley = add(new THREE.Mesh(new THREE.CircleGeometry(0.19, 36), tint('v-harley')), -2.65, 1.18, -0.5);
    harley.rotation.y = Math.PI / 2;
  }

  // ---- the bend into the nook: brick and the gold tinsel curtain ----
  brickBand(bendWall, bendWall.len, 0);
  const tinsel = paint(256, 256, (g, w) => {
    g.fillStyle = '#3a2c10'; g.fillRect(0, 0, w, w);
    for (let x = 0; x < w; x += 4) {
      for (let y = 0; y < w; y += 9) {
        g.fillStyle = ['#fff3b0', '#d7a92c', '#8f6a14', '#f4d35e', '#6fbf6a'][(rnd() * (rnd() > 0.93 ? 5 : 4)) | 0];
        g.fillRect(x, y + (x % 3), 2.4, 8);
      }
    }
  });
  panel(bendWall, bendWall.len - 0.1, 2.0, lit(tinsel, { color: 0xb8b0a0 }), 0, 1.1, 0.02);
  disc(bendWall, 'v-round', 0.27, 0, 2.3, 0.05, 0xffffff);
  glow(bendWall, 0xffd860, 1.1, 1.1, 0, 2.3, 0.3, 0.055);

  // ---- sofa nook: the CHEERS wall and the Moe banner ----
  hang(nookBack, 'mural', nookBack.len, nookBack.len / 2, 0, 1.2, 0xc8c8c8, 0.012);
  hang(nookBack, 'cheers', nookBack.len, 0.81, 0, 2.55, 0xd8d8d8, 0.014);
  glow(nookBack, 0xff7a2a, 1.4, 0.8, 0.2, 2.55, 0.28);
  // facing the couch: wood on the right, a lit glass panel on the left
  brickBand(nookJamb, nookJamb.len, 0);
  panel(nookJamb, nookJamb.len, 2.1, std(0xffffff, 0.6, { map: wood([1, 2], '#4a2614', 3) }), 0, 1.05, 0.008);
  brickBand(nookLeft, nookLeft.len, 0);
  panel(nookLeft, nookLeft.len, 2.1, std(0xffffff, 0.6, { map: wood([2, 2], '#4a2614', 4) }), 0, 1.05, 0.008);

  // ---- street front: the glass panel behind the couch, then the double door ----
  const frame = std(0x4a2c14, 0.5);
  const fairy = [];
  const frosted = (top, bottom) => lit(paint(64, 256, (g, w, h) => {
    const k = g.createLinearGradient(0, 0, 0, h);
    k.addColorStop(0, top); k.addColorStop(1, bottom);
    g.fillStyle = k; g.fillRect(0, 0, w, h);
  }));
  // fairy lights down one side of a frame
  const beads = (wall, u, y0, y1) => {
    for (let y = y0; y <= y1; y += 0.11) fairy.push(wall.localToWorld(new THREE.Vector3(u + Math.sin(y * 23) * 0.015, y, 0.085)).toArray());
  };
  {
    const w = nookRight.len, pane = (w - 0.24) / 2;
    brickBand(nookRight, w, 0);
    nookRight.updateMatrixWorld();
    box(w, 2.15, 0.02, frame, 0, 1.075, 0.01, nookRight);
    [-1, 1].forEach((side) => {
      const u = side * (pane / 2 + 0.04);
      panel(nookRight, pane, 1.42, frosted('#c9b8ee', '#8f7fc4'), u, 1.36, 0.025);
      beads(nookRight, u - pane / 2, 0.7, 2.05);
      beads(nookRight, u + pane / 2, 0.7, 2.05);
    });
    const sign = paint(64, 96, (g) => {
      g.fillStyle = '#f4f1e8'; g.fillRect(0, 0, 64, 96);
      g.strokeStyle = '#c8201c'; g.lineWidth = 6; g.beginPath(); g.arc(32, 36, 20, 0, 7); g.moveTo(18, 22); g.lineTo(46, 50); g.stroke();
      g.fillStyle = '#222'; g.fillRect(12, 70, 40, 5); g.fillRect(18, 80, 28, 5);
    });
    // on the pane nearer the room, above the couch's back
    panel(nookRight, 0.17, 0.25, lit(sign), nookRight.u(NOOK.front - 0.8, NOOK.z1), 1.55, 0.032);
  }
  brickBand(doorWall, doorWall.len, 0);
  panel(doorWall, doorWall.len, 2.1, std(0xffffff, 0.6, { map: wood([2, 1], '#3b2112', 4) }), 0, 1.05, 0.008);
  {
    const at = doorWall.u(NOOK.front, NOOK.z1 + 0.82);
    doorWall.updateMatrixWorld();
    box(1.5, 2.3, 0.05, frame, at, 1.15, 0.025, doorWall);
    [-1, 1].forEach((side) => {
      const u = at + side * 0.36;
      box(0.66, 2.18, 0.04, std(0x2c180a, 0.5), u, 1.1, 0.045, doorWall);
      panel(doorWall, 0.5, 1.8, frosted('#b9a6f2', '#7564b8'), u, 1.18, 0.068);
      // a wreath of coloured lights on each leaf
      const colours = [0x35e0ff, 0x4a6bff, 0x50ff7a, 0xffffff, 0xff4fd0];
      for (let i = 0; i < 34; i++) {
        const t = (i / 34) * Math.PI * 2, rad = 0.17 + (i % 3 - 1) * 0.028;
        add(new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 4), lit(null, { color: colours[(i * 3) % 5] })), u + Math.cos(t) * rad, 1.62 + Math.sin(t) * rad * 1.15, 0.085, doorWall);
      }
      glow(doorWall, 0x6ad0ff, 0.55, 0.6, u, 1.62, 0.45, 0.095);
      box(0.03, 0.2, 0.04, M.brass, at + side * 0.07, 1.05, 0.085, doorWall);
    });
  }
  copies(new THREE.SphereGeometry(0.011, 6, 4), lit(null, { color: 0xfff1c0 }), fairy);

  brickBand(doorEnd, doorEnd.len, 0);
  quilted(doorEnd, 2.4, doorEnd.u(-1.4, 7.6));
  hang(doorEnd, 'shirts', 1.55, 0.78, doorEnd.u(1.2, 7.6), 2.45);
  hang(doorEnd, 'stones', 0.62, 0.62, doorEnd.u(-0.2, 7.6), 1.6);

  // ---- the decorated wall: red pipes, discs and lamps ----
  const pipeRed = std(0xb3231c, 0.35, { metalness: 0.45, emissive: 0x2a0503 });
  const tube3 = (a, b) => {
    const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b);
    const m = add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, from.distanceTo(to), 10), pipeRed), 0, 0, 0);
    m.position.addVectors(from, to).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.sub(from).normalize());
    add(new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), pipeRed), ...b);
    add(new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), pipeRed), ...a);
  };
  const PX = 3.42;
  [-4.4, -2.2, 0.0].forEach((z, i) => {
    tube3([PX, 1.35, z - 0.75], [PX, 2.65, z - 0.75]);
    tube3([PX, 2.65, z - 0.75], [PX, 2.65, z + 0.2]);
    tube3([PX, 2.65, z + 0.2], [PX, 2.1, z + 0.55]);
    tube3([PX, 1.35, z - 0.75], [PX, 1.35, z - 0.25]);
    const u = pipeWall.u(3.5, z);
    disc(pipeWall, ['v-rhcp', 'v-heineken', 'v-harley'][i], 0.3, u + 0.05, 1.95);
    const lampZ = z + 0.82;
    box(0.1, 0.26, 0.16, M.matte, 3.43, 2.2, lampZ);
    box(0.02, 0.2, 0.1, lit(null, { color: 0xffd87a }), 3.37, 2.2, lampZ);
    halo(0xffb040, 0.8, 0.8, 3.35, 2.2, lampZ, -Math.PI / 2, 0.45);
  });
  [['p5', 0.34, 0.66, -6.2], ['p3', 0.27, 0.55, -5.55], ['nirvana', 0.26, 1.4, -6.9], ['queen', 0.5, 0.5, -1.2]].forEach(([n, w, h, z]) => hang(pipeWall, n, w, h, pipeWall.u(3.5, z), 1.95));
  [-3.3, 1.0].forEach((z) => {
    box(0.08, 0.6, 1.0, M.matte, 3.42, 2.55, z);
    plane(0.92, 0.52, tint(z < 0 ? 'tv-wall' : 'tv-acdc', 0xffffff), 3.36, 2.55, z, -Math.PI / 2);
  });

  // ---- booths: tufted backs standing out from the pipe wall ----
  BOOTH_BACKS.forEach((z, i) => {
    box(1.45, 0.98, 0.14, M.matte, 2.78, 0.49, z);
    [1, -1].forEach((side) => {
      if ((i === 0 && side === -1) || (i === BOOTH_BACKS.length - 1 && side === 1)) return;
      box(1.4, 0.62, 0.06, M.tufted, 2.78, 0.72, z + side * 0.09);
      box(1.4, 0.4, 0.4, M.red, 2.78, 0.2, z + side * 0.28);
      const roll = cyl(0.075, 0.075, 1.4, M.tufted, 2.78, 1.04, z + side * 0.03, 14);
      roll.rotation.z = Math.PI / 2;
    });
    shade(2.75, z, 1.7);
  });

  // ---- sofas: under the Moe sign, and around the long table in the nook ----
  const sofa = (w, x, z, ry) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    scene.add(g);
    box(w, 0.22, 0.52, M.matte, 0, 0.11, 0.3, g);
    box(w, 0.22, 0.56, M.red, 0, 0.34, 0.31, g);
    box(w, 0.56, 0.14, M.tufted, 0, 0.7, 0.09, g);
    cyl(0.085, 0.085, w, M.tufted, 0, 0.98, 0.09, 16, g).rotation.z = Math.PI / 2;
    return g;
  };
  {
    const ry = Math.atan2(SOFA.out[0], SOFA.out[1]);
    const half = COUCH.len / 2;
    [-half / 2, half / 2].forEach((u) => sofa(half - 0.01, ...onSofa(COUCH.mid + u, 0.03), ry));
    [COUCH.from - 0.04, COUCH.to + 0.04].forEach((u) => {
      const [x, z] = onSofa(u, 0.33);
      box(0.08, 2.05, 0.66, std(0xffffff, 0.6, { map: wood([1, 2], '#4a2418', 3), emissive: 0x0e0503 }), x, 1.025, z).rotation.y = ry;
    });
    [-0.8, 0, 0.8].forEach((u) => shade(...onSofa(COUCH.mid + u, 0.35), 1.1));
  }
  // the couch takes about two thirds of the nook's wall
  sofa(3.27, NOOK.back + 0.03, 3.1, Math.PI / 2);
  sofa(1.35, NOOK.back + 0.78, NOOK.z0, 0);
  sofa(1.35, NOOK.back + 0.78, NOOK.z1, Math.PI);
  [2.5, 3.7].forEach((z) => {
    box(0.5, 0.72, 0.07, M.legs, NOOK.back + 1.05, 0.36, z);
    shade(NOOK.back + 1.05, z, 1.2);
  });
  [2.75, 3.45].forEach((z) => cyl(0.04, 0.05, 0.16, M.gel, NOOK.back + 1.05, 0.87, z, 10));

  // ---- the bar: green-lit counter, back bar, fridge and signs ----
  box(0.5, 1.06, 5.55, M.olive, 1.4, 0.53, 4.8);
  box(0.7, 0.07, 5.65, std(0x17100c, 0.18, { metalness: 0.2 }), 1.36, 1.1, 4.8);
  box(0.02, 0.035, 5.55, lit(null, { color: 0x45ff7a }), 1.14, 1.04, 4.8);
  box(0.5, 0.035, 0.02, lit(null, { color: 0x45ff7a }), 1.4, 1.04, 2.01);
  halo(0x21f070, 6.0, 0.8, 1.13, 0.98, 4.8, -Math.PI / 2, 0.4);
  floorGlow(0x19e870, 1.6, 6.8, 0.9, 4.8, 0.3);
  cyl(0.07, 0.09, 0.42, M.chrome, 1.45, 1.35, 4.3);
  [-0.1, 0.1].forEach((dz) => cyl(0.018, 0.03, 0.2, M.matte, 1.36, 1.62, 4.3 + dz, 8));
  [2.4, 2.6, 5.5, 6.3].forEach((z, i) => cyl(0.06, 0.05, 0.2, M.gel, 1.32 + (i % 2) * 0.12, 1.235, z, 12));
  box(0.02, 0.22, 0.34, lit(null, { color: 0x9fb8c8 }), 1.55, 1.28, 3.0);

  box(0.4, 1.0, 4.4, M.dark, 3.28, 0.5, 4.6);
  brickBand(pipeWall, 5.6, pipeWall.u(3.5, 4.8), 2.55, 0.9);
  panel(pipeWall, 2.9, 0.85, lit(bricks([2.9, 0.8], [190, 140, 60]), { color: 0xc89a40 }), pipeWall.u(3.5, 4.3), 1.5);
  const bottles = [];
  [1.04, 1.44, 1.84].forEach((y) => {
    box(0.26, 0.03, 2.9, M.chrome, 3.35, y - 0.02, 4.3);
    for (let z = 2.95; z < 5.7; z += 0.13) bottles.push([3.33 + rnd() * 0.04, y, z + rnd() * 0.02, 0, 0, 0, 0.8 + rnd() * 0.3]);
  });
  const bottleGeo = new THREE.LatheGeometry([[0, 0], [0.045, 0], [0.045, 0.19], [0.016, 0.25], [0.016, 0.33], [0, 0.33]].map(([x, y]) => new THREE.Vector2(x, y)), 10);
  const glass = copies(bottleGeo, std(0xffffff, 0.15, { metalness: 0.15, emissive: 0x241a08 }), bottles);
  const liquor = [0x3f8a4a, 0xa0581c, 0xd8c9a0, 0x8c1f2f, 0xc9992e, 0x2a5a90].map((c) => new THREE.Color(c));
  bottles.forEach((_, i) => glass.setColorAt(i, liquor[(rnd() * liquor.length) | 0]));
  // the green PROST fridge at the far end of the back bar
  box(0.55, 1.95, 0.64, M.matte, 3.2, 0.975, 2.3);
  plane(0.56, 1.9, tint('v-prost', 0xffffff), 2.915, 0.99, 2.3, -Math.PI / 2);
  box(0.55, 1.95, 0.64, M.matte, 3.2, 0.975, 6.6);
  plane(0.56, 1.9, tint('fridge', 0xd4d4d4), 2.915, 0.99, 6.6, -Math.PI / 2);
  plane(1.35, 0.52, tint('v-neon', 0xffffff), 3.44, 2.45, 4.3, -Math.PI / 2);
  halo(0xff5a2a, 2.2, 1.1, 3.43, 2.45, 4.3, -Math.PI / 2, 0.22);
  // column at the end of the bar with the Amstel, Chili Peppers and Heineken signs
  pillar(2.8, 1.68, 1.4, 0.5);
  [['v-amstel', 0.32, 2.5], ['v-rhcp', 0.19, 1.95], ['v-heineken', 0.21, 1.48]].forEach(([n, r, y]) => {
    const m = add(new THREE.Mesh(new THREE.CircleGeometry(r, 36), tint(n, 0xffffff)), 2.4, y, 1.95);
    m.rotation.y = 0;
  });
  halo(0xfff0d0, 1.2, 1.2, 2.4, 2.5, 1.96, 0, 0.25);

  // ---- stage on pallets: neon, drums, amps, kegs ----
  const stageX = 0.27, stageZ = -6.78;
  [0.06, 0.2].forEach((y) => {
    box(4.15, 0.04, 1.45, M.legs, stageX, y + 0.02, stageZ);
    for (let x = -1.75; x <= 2.3; x += 0.45) box(0.14, 0.1, 1.45, M.dark, x, y - 0.03, stageZ);
  });
  box(4.15, 0.03, 1.45, std(0x123c46, 0.6), stageX, 0.27, stageZ);
  panel(stageWall, stageWall.len, H, std(0x141a24, 0.85), 0, H / 2, 0.008);
  {
    const u = (x) => stageWall.u(x, -7.5);
    panel(stageWall, 1.55, 0.97, additive(photo('moe-stage')), u(0.3), 2.2, 0.05);
    glow(stageWall, 0xffd21a, 2.6, 1.6, u(0.3), 2.2, 0.2, 0.04);
    glow(stageWall, 0x2a6aff, 4.2, 2.2, u(0.3), 0.8, 0.45, 0.03);
    hang(stageWall, 'v-republica', 0.78, 0.89, u(-1.35), 2.0, 0xffffff);
    // doorway to the toilets
    box(0.95, 2.15, 0.04, std(0x07070a, 1), u(-3.9), 1.07, 0.02, stageWall);
    const wc = paint(128, 64, (g) => {
      g.fillStyle = '#111'; g.fillRect(0, 0, 128, 64);
      g.fillStyle = '#ffe6a8'; g.font = '700 42px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('WC', 64, 34);
    });
    panel(stageWall, 0.4, 0.2, lit(wc), u(-3.9), 2.35, 0.04);
    // door to the backoffice, in the corner between the stage and the sofas
    box(1.04, 2.22, 0.05, M.legs, u(2.92), 1.11, 0.02, stageWall);
    box(0.9, 2.12, 0.05, M.dark, u(2.92), 1.06, 0.035, stageWall);
    [1.55, 0.55].forEach((y) => box(0.6, 0.72, 0.02, M.dark, u(2.92), y, 0.065, stageWall));
    box(0.04, 0.16, 0.06, M.brass, u(2.59), 1.04, 0.09, stageWall);
    box(0.24, 0.07, 0.06, lit(null, { color: 0xffd87a }), u(2.92), 2.4, 0.04, stageWall);
    glow(stageWall, 0xffb040, 1.4, 1.3, u(2.92), 2.05, 0.32, 0.075);
  }
  floorGlow(0x2a7bff, 3.6, 1.6, stageX, -6.6, 0.45, 0.292);
  floorGlow(0x2a5bff, 4.5, 2.6, 0.2, -5.3, 0.3);
  {
    const shell = std(0x2a2f90, 0.22, { metalness: 0.45, emissive: 0x0c1260 });
    const skin = paint(256, 256, (g) => {
      g.fillStyle = '#242a7a'; g.fillRect(0, 0, 256, 256);
      g.fillStyle = '#f3e8ff'; g.font = 'italic 700 60px serif'; g.textAlign = 'center'; g.fillText('Pearl', 128, 82);
      g.fillStyle = '#05061c'; g.beginPath(); g.arc(88, 168, 26, 0, 7); g.fill();
    });
    const drum = (r, len, x, y, z, tilt) => {
      const m = add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 28), [shell, M.white, shell]), x, y, z);
      m.rotation.x = tilt;
      cyl(r + 0.012, r + 0.012, 0.025, M.chrome, 0, len / 2 - 0.012, 0, 28, m);
      // the hoop is a ring of chrome under the skin, so keep the skin on top
      m.children[0].position.y -= 0.014;
      return m;
    };
    const X = 0.3, Z = -6.95;
    drum(0.34, 0.4, X, 0.64, Z, Math.PI / 2);
    add(new THREE.Mesh(new THREE.CircleGeometry(0.31, 40), lit(skin)), X, 0.64, Z + 0.215);
    drum(0.18, 0.22, X - 0.23, 1.16, Z - 0.1, 0.5);
    drum(0.19, 0.24, X + 0.23, 1.18, Z - 0.1, 0.5);
    drum(0.25, 0.4, X + 0.67, 0.7, Z + 0.05, 0.08);
    drum(0.19, 0.14, X - 0.53, 0.86, Z + 0.05, 0.12);
    [[X - 0.7, 1.44, Z], [X + 1.0, 1.52, Z - 0.15], [X + 0.85, 1.29, Z + 0.15]].forEach(([x, y, z]) => {
      cyl(0.27, 0.27, 0.012, M.brass, x, y, z, 28).rotation.x = 0.18;
      cyl(0.015, 0.015, y - 0.28, M.chrome, x, (y + 0.28) / 2, z, 8);
    });
    [[X - 0.53, Z + 0.05, 0.52], [X - 0.37, Z - 0.1, 0.8]].forEach(([x, z, h]) => cyl(0.015, 0.02, h, M.chrome, x, 0.28 + h / 2, z, 8));
  }
  // monitor, mixer rack, kegs and the green stool
  const wedge = box(0.6, 0.3, 0.4, M.matte, -1.0, 0.45, -6.35);
  wedge.rotation.set(-0.4, 0.2, 0);
  [0.45, 0.65, 0.85].forEach((y) => box(0.55, 0.16, 0.4, M.vinyl, -1.45, y, -7.1));
  const keg = lathe([[0, 0], [0.17, 0], [0.19, 0.04], [0.19, 0.16], [0.205, 0.18], [0.19, 0.2], [0.19, 0.4], [0.205, 0.42], [0.19, 0.44], [0.19, 0.55], [0.15, 0.58], [0, 0.58]]);
  copies(keg, M.chrome, [[-1.45, 0.93, -7.1], [2.15, 0.29, -6.9], [-4.72, 0, -7.12], [-4.72, 0.58, -7.12]]);
  cyl(0.19, 0.19, 0.05, std(0x1f7a46, 0.4), 1.75, 0.86, -6.45, 24);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => box(0.035, 0.56, 0.035, M.dark, 1.75 + a * 0.12, 0.56, -6.45 + b * 0.12));
  // lighting truss and spot cans over the stage
  box(3.8, 0.05, 0.05, M.chrome, 0.2, 2.82, -5.9);
  [-1.4, -0.85, -0.3, 0.8, 1.35, 1.9].forEach((x, i) => {
    cyl(0.07, 0.09, 0.18, M.matte, x, 2.71, -5.9, 12).rotation.x = -0.5;
    halo([0x2a6aff, 0x30ff80][i % 2], 0.24, 0.24, x, 2.66, -5.8, 0, 0.8);
  });

  // ---- ceiling: conduits, fans, pennants and fairy lights ----
  const tube = std(0x8d887a, 0.6, { emissive: 0x1a1810 });
  [[-1.5, -0.5, 13], [1.7, 0.2, 14]].forEach(([x, z, len]) => box(0.03, 0.03, len, tube, x, H - 0.02, z));
  [2.4, -4.6].forEach((z) => box(5.6, 0.03, 0.03, tube, 0.2, H - 0.025, z));
  const flags = [[], [], []], bulbs = [], santas = [];
  const string = (ax, az, bx, bz) => {
    const len = Math.hypot(bx - ax, bz - az), ry = Math.atan2(bx - ax, bz - az) + Math.PI / 2;
    const sag = (t) => H - 0.14 - Math.sin(t * Math.PI) * 0.14;
    for (let d = 0.15, i = 0; d < len; d += 0.3, i++) {
      const t = d / len;
      flags[i % 3].push([ax + (bx - ax) * t, sag(t) - 0.1, az + (bz - az) * t, 0, ry, 0]);
    }
    for (let d = 0.05; d < len; d += 0.17) {
      const t = d / len;
      bulbs.push([ax + (bx - ax) * t + 0.03, sag(t) + 0.01, az + (bz - az) * t]);
    }
    santas.push([(ax + bx) / 2, H - 0.14, (az + bz) / 2]);
  };
  string(-3.3, 6.8, 3.4, 5.0);
  string(-3.3, 3.6, 3.4, 2.2);
  string(-2.7, 0.2, 3.4, -1.4);
  string(-2.7, -2.0, 3.4, -3.9);
  string(-2.7, -3.9, 3.4, -5.7);
  const pennant = new THREE.BufferGeometry();
  pennant.setAttribute('position', new THREE.Float32BufferAttribute([-0.11, 0.1, 0, 0.11, 0.1, 0, 0, -0.17, 0], 3));
  [0xd8261e, 0xf2c21a, 0x17151a].forEach((c, i) => copies(pennant, new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }), flags[i]));
  copies(new THREE.SphereGeometry(0.014, 6, 4), lit(null, { color: 0xffe9b0 }), bulbs);
  copies(new THREE.ConeGeometry(0.11, 0.24, 14), std(0xc81e22, 0.7, { emissive: 0x2a0406 }), santas.map(([x, y, z]) => [x, y - 0.06, z, 0, 0, 0.35]));
  copies(new THREE.TorusGeometry(0.1, 0.028, 8, 20).rotateX(Math.PI / 2), M.white, santas.map(([x, y, z]) => [x + 0.04, y - 0.175, z, 0, 0, 0.35]));
  const fans = [[0.1, 4.9], [-0.2, 0.9], [0.1, -3.0]].map(([x, z], i) => {
    cyl(0.02, 0.02, 0.2, M.white, x, H - 0.1, z, 8);
    const g = new THREE.Group();
    g.position.set(x, H - 0.23, z);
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
  const stools = STOOL_Z.map((z) => [0.78, z]);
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

  // ---- tables, their seats and what sits on them ----
  const tables = await loadTables();
  const bookable = new Map();          // table id → { table, top }
  const targets = [];                  // generous boxes round each bookable table
  const solids = [];                   // what is really seen: table tops and signs
  const plain = (label) => String(label || '').normalize('NFD').replace(/\p{M}|\s/gu, '').toLowerCase();
  const tableNamed = (label) => tables.find((t) => plain(t.label) === plain(label));

  const tentMat = (text) => lit(paint(128, 176, (g, w, h) => {
    g.fillStyle = '#eeeae0'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1c2440'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${text.length > 1 ? 82 : 112}px "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive`;
    g.fillText(text, w / 2, h / 2 + 6);
  }), { side: THREE.DoubleSide, color: 0xdddddd });

  // an unseen box that answers for a table: round its top, or over its sofa
  function hitBox(table, w, h, d, x, y, z, top, ry = 0) {
    const hit = box(w, h, d, M.matte, x, y, z);
    hit.rotation.y = ry;
    hit.visible = false;                 // only there to be tapped
    const entry = bookable.get(table.id) || { table, top };
    hit.userData.entry = entry;
    bookable.set(table.id, entry);
    top.userData.entry = entry;
    targets.push(hit);
  }

  const parts = { leg: [], rail: [], ottoman: [], seat: [], post: [], gel: [], ash: [] };
  // a folding table of w × d, with black ottomans or wooden stools around it
  function setTable(x, z, ry, { w = 0.72, d = 0.72, ottomans = [], wooden = [], bare = false } = {}) {
    const c = Math.cos(ry), s = Math.sin(ry);
    const to = (dx, y, dz) => [x + dx * c + dz * s, y, z - dx * s + dz * c];
    const top = box(w, 0.05, d, M.wood.clone(), x, 0.76, z);
    top.rotation.y = ry;
    solids.push(top);
    [-d * 0.4, d * 0.4].forEach((dz) => {
      parts.leg.push([...to(0, 0.37, dz), 0, ry, 0.62], [...to(0, 0.37, dz), 0, ry, -0.62]);
    });
    (d > 1 ? [-d * 0.22, d * 0.22] : [0]).forEach((dz) => {
      parts.rail.push([...to(-0.26, 0.1, dz), 0, ry], [...to(0.26, 0.1, dz), 0, ry]);
    });
    ottomans.forEach(([dx, dz]) => { const p = to(dx, 0, dz); parts.ottoman.push(p); shade(p[0], p[2], 0.55); });
    wooden.forEach(([dx, dz]) => {
      const p = to(dx, 0, dz);
      parts.seat.push([p[0], 0.55, p[2]]);
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => parts.post.push([p[0] + a * 0.1, 0.27, p[2] + b * 0.1]));
      shade(p[0], p[2], 0.5);
    });
    if (!bare) {
      top.userData.clutter = parts.gel.length;     // its bottle and ashtray
      parts.gel.push(to(-0.14, 0.785, 0.01));
      parts.ash.push([...to(0.2, 0.8, 0.1), 0, rnd(), 0]);
    }
    shade(x, z, Math.max(w, d) * 1.5);
    return top;
  }
  const card = (text, x, z) => {
    // back to back, so the number reads from both sides
    const map = tentMat(text);
    map.side = THREE.FrontSide;
    return [
      plane(0.13, 0.18, map, x, 0.875, z + 0.008),
      plane(0.13, 0.18, map, x, 0.875, z - 0.008, Math.PI),
    ];
  };
  const numberCards = new Map();       // table id → the little number card(s)

  // a table of the drawing that takes bookings under `label`: its little number
  // card and the box that catches taps. Without that table in the system it
  // stays as furniture.
  function book(label, top, { w = 0.86, d = 0.86, card: cards = true } = {}) {
    const table = tableNamed(label);
    const { x, z } = top.position;
    const faces = cards ? card(codeOf(label), x + 0.05, z) : [];
    if (!table) return;
    numberCards.set(table.id, faces);
    hitBox(table, w, 0.45, d, x, 0.88, z, top);
  }
  // tapping the sofa is tapping its table
  function bookSofa(label, w, d, x, z, ry = 0) {
    const table = tableNamed(label);
    const entry = table && bookable.get(table.id);
    if (entry) hitBox(table, w, 0.9, d, x, 0.6, z, entry.top, ry);
  }

  Object.entries(TABLE_SPOTS).forEach(([n, [x, z]]) => {
    const big = n < 4;
    const long = n === '7';
    const top = setTable(x, z, 0, long ? LONG : big
      ? { w: 1.05, d: 0.66, wooden: [[-0.25, -0.52], [0.25, -0.52], [-0.25, 0.52], [0.25, 0.52]] }
      : n < 8 ? { ottomans: [[-0.46, 0.1], [0.46, -0.1], [0.1, -0.48], [-0.1, 0.48]] } : { w: 0.85 });
    book(`Mesa ${n}`, top, { w: big ? 1.1 : 0.86, d: long ? 1.4 : 0.86 });
  });
  // the second lane, the small tables and the corner one: Mesa 9 to 15
  SECOND_ROW.forEach(([x, z], i) => {
    const long = z === LONG_Z;
    const top = setTable(x, z, 0, long ? LONG : { ottomans: [[-0.46, 0.1], [0.46, -0.1], [0.1, -0.48], [-0.1, 0.48]] });
    book(`Mesa ${9 + i}`, top, { d: long ? 1.4 : 0.86 });
  });
  SMALL_TABLES.forEach(([x, z], i) => {
    const top = setTable(x, z, 0, { w: 0.6, d: 0.6, ottomans: [[0.05, -0.44], [0.4, 0.15]] });
    book(`Mesa ${13 + i}`, top, { w: 0.75, d: 0.75 });
  });
  book('Mesa 15', setTable(...CORNER_TABLE, CORNER_TURN, { ottomans: [[-0.45, 0.1], [0.45, -0.1]] }), { w: 0.8, d: 0.8 });
  // the sofas. Sofá 1 and 2: under the Moe sign
  {
    const ry = Math.atan2(SOFA.out[0], SOFA.out[1]);
    [-0.52, 0.52].forEach((u, i) => {
      const [x, z] = onSofa(COUCH.mid + u, 0.92);
      book(`Sofá ${i + 1}`, setTable(x, z, ry, { w: 0.66, d: 0.55 }), { w: 0.8, d: 0.75 });
      bookSofa(`Sofá ${i + 1}`, COUCH.len / 2, 0.62, ...onSofa(COUCH.mid + Math.sign(u) * COUCH.len / 4, 0.34), ry);
    });
  }
  // Sofá 3: the nook, round its long table
  {
    const top = box(0.66, 0.06, 1.6, M.wood.clone(), NOOK.back + 1.05, 0.75, 3.1);
    solids.push(top);
    book('Sofá 3', top, { w: 0.8, d: 1.7 });
    bookSofa('Sofá 3', 0.65, 3.27, NOOK.back + 0.34, 3.1);
    [NOOK.z0 + 0.3, NOOK.z1 - 0.3].forEach((z) => bookSofa('Sofá 3', 1.35, 0.6, NOOK.back + 0.78, z));
  }
  // Sofá 4 and 5: the double sofas along the pipe wall (Mesa 8 has the third)
  BOOTH_TABLES.forEach(([x, z], i) => book(`Sofá ${4 + i}`, setTable(x, z, 0, { w: 0.85 })));
  [['Mesa 8', TABLE_SPOTS[8]], ...BOOTH_TABLES.map((p, i) => [`Sofá ${4 + i}`, p])].forEach(([label, [x, z]]) => {
    [-0.68, 0.68].forEach((dz) => bookSofa(label, 1.45, 0.5, x + 0.08, z + dz));
  });
  copies(new THREE.BoxGeometry(0.05, 0.92, 0.045), M.legs, parts.leg);
  copies(new THREE.BoxGeometry(0.045, 0.045, 0.56), M.legs, parts.rail);
  copies(lathe([[0, 0], [0.17, 0], [0.19, 0.03], [0.19, 0.43], [0.16, 0.47], [0, 0.485]]), M.vinyl, parts.ottoman);
  copies(new THREE.CylinderGeometry(0.165, 0.165, 0.055, 22), M.dark, parts.seat);
  copies(new THREE.BoxGeometry(0.04, 0.54, 0.04), M.dark, parts.post);
  const bottlesOnTables = copies(lathe([[0, 0], [0.038, 0], [0.04, 0.13], [0.018, 0.17], [0, 0.17]], 14), M.gel, parts.gel);
  const ashtrays = copies(lathe([[0, 0], [0.04, 0], [0.065, 0.035], [0.05, 0.035], [0.03, 0.012], [0, 0.012]], 5), M.ash, parts.ash);
  // cleared off a reserved table, so nothing stands in front of its sign
  const asSet = [bottlesOnTables, ashtrays].map((mesh) => mesh.instanceMatrix.array.slice());
  function clearTable(i, clear) {
    if (i === undefined) return;
    [bottlesOnTables, ashtrays].forEach((mesh, k) => {
      const m = new THREE.Matrix4().fromArray(asSet[k], i * 16);
      if (clear) m.scale(new THREE.Vector3(0, 0, 0));
      mesh.setMatrixAt(i, m);
      mesh.instanceMatrix.needsUpdate = true;
    });
  }

  // the two bookable places at the counter
  Object.entries(BARRA_STOOLS).forEach(([n, i]) => {
    const table = tableNamed(`Barra ${n}`);
    if (!table) return;
    const z = STOOL_Z[i];
    const top = box(0.3, 0.012, 0.3, std(0x3a2a18, 0.4), 1.18, 1.142, z);
    numberCards.set(table.id, [plane(0.13, 0.17, tentMat(`B${n}`), 1.2, 1.23, z, -Math.PI / 2)]);
    solids.push(top);
    hitBox(table, 0.75, 0.75, 0.6, 0.95, 0.95, z, top);
  });
  copies(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadeTex, transparent: true, depthWrite: false }), shadows);

  // the guideline painted on the floor: small arrows pointing from the door
  // inwards, and a ring at each place worth stopping
  {
    // a near-black lane under bright arrows: it stands out from the pale tiles
    // whatever colour the lights throw on them
    const dark = lit(null, { color: 0x141018 }), yellow = lit(null, { color: 0xffd60a });
    const flatAt = (y) => ([x, z]) => [x, y, z, -Math.PI / 2];
    guideSegments.forEach(([[ax, az], [bx, bz]]) => {
      const strip = plane(0.3, Math.hypot(bx - ax, bz - az), dark, (ax + bx) / 2, 0.018, (az + bz) / 2);
      strip.rotation.set(-Math.PI / 2, 0, Math.atan2(bx - ax, bz - az));
    });
    // round off the ends and corners of the lane
    copies(new THREE.CircleGeometry(0.15, 24), dark, GUIDE.flat().map(flatAt(0.018)));
    const arrow = new THREE.Shape([[0, 0.085], [0.1, -0.035], [0.1, -0.085], [0, 0.03], [-0.1, -0.085], [-0.1, -0.035]].map(([x, y]) => new THREE.Vector2(x, y)));
    const spots = [];
    guideSegments.forEach(([[ax, az], [bx, bz]]) => {
      const len = Math.hypot(bx - ax, bz - az), n = Math.floor(len / 0.32);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        if (GUIDE_STOPS.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < 0.24)) continue;
        // laid flat, the shape's +y looks down -z
        spots.push([x, 0.022, z, -Math.PI / 2, Math.atan2(ax - bx, az - bz), 0, 1.15]);
      }
    });
    copies(new THREE.ShapeGeometry(arrow), yellow, spots);
    copies(new THREE.CircleGeometry(0.2, 28), dark, GUIDE_STOPS.map(flatAt(0.02)));
    copies(new THREE.RingGeometry(0.11, 0.16, 28), yellow, GUIDE_STOPS.map(flatAt(0.022)));
    copies(new THREE.CircleGeometry(0.055, 20), yellow, GUIDE_STOPS.map(flatAt(0.022)));
  }

  // ---- "RESERVADO" cards standing on the apartada tables ----
  const reservedFace = (number) => lit(paint(512, 256, (g, w, h) => {
    g.fillStyle = '#d0101c'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; g.fillRect(14, 14, w - 28, h - 28);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#d0101c'; g.font = '900 86px "Arial Black", Arial, sans-serif';
    g.fillText('RESERVADO', w / 2, 102, w - 56);
    g.fillStyle = '#1c2440'; g.font = '700 70px Arial, sans-serif';
    g.fillText(number, w / 2, 194, w - 56);
  }));
  const edge = std(0x8a0a12, 0.6);
  // One per bookable table, resting on its top in place of the number card. It
  // swivels where it stands to face the visitor; tapping it is tapping the table.
  bookable.forEach((entry) => {
    const { x, y, z } = entry.top.position;
    const counter = y > 1;                 // the two places at the bar
    const w = counter ? 0.34 : 0.42, h = w / 2;
    const face = reservedFace(String(entry.table.label));
    const sign = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.02), [edge, edge, edge, edge, face, edge]);
    const base = y + (counter ? 0.006 : 0.025);      // the surface it stands on
    sign.position.set(counter ? 1.2 : x, base + h / 2, z);
    sign.userData.entry = entry;
    entry.notice = sign;
    scene.add(sign);
    solids.push(sign);
  });
  function turnNotices() {
    bookable.forEach(({ notice }) => {
      notice.rotation.y = Math.atan2(pos.x - notice.position.x, pos.z - notice.position.z);
    });
  }

  // gold + red notice = already apartada tonight; brighter gold = under the pointer
  let hovered = null;
  function repaint() {
    bookable.forEach((entry) => {
      const reserved = Number(entry.table.reservedTonight) > 0;
      const hot = entry === hovered;
      entry.top.material.color.setHex(reserved ? 0xffd23a : 0xffffff);
      entry.top.material.emissive.setHex(hot ? 0x8a6400 : reserved ? 0xa87c00 : 0x000000);
      entry.notice.visible = reserved;
      clearTable(entry.top.userData.clutter, reserved);
      numberCards.get(entry.table.id)?.forEach((face) => { face.visible = !reserved; });
    });
    pins.forEach(({ entry, node }) => {
      const reserved = Number(entry.table.reservedTonight) > 0;
      const state = `${entry.table.label}: ${reserved ? 'reservada' : 'libre, reservar'}`;
      node.classList.toggle('taken', reserved);
      node.classList.toggle('hot', entry === hovered);
      node.setAttribute('aria-label', state);
      choices.get(entry.table.id).classList.toggle('taken', reserved);
      choices.get(entry.table.id).setAttribute('aria-label', state);
    });
    drawMap();
    dirty = true;
  }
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
  let steer = false, arrive = null;    // face the way we walk, then what to look at
  const WALK = 3.0;
  const stick = { x: 0, y: 0 };        // thumb stick: -1…1, y is forwards
  // turn the short way round
  const turnTo = (a) => { goalYaw = yaw + Math.atan2(Math.sin(a - yaw), Math.cos(a - yaw)); };

  const marker = new THREE.Mesh(new THREE.RingGeometry(0.13, 0.18, 32), lit(null, { color: 0xffd60a, transparent: true, opacity: 0.9, depthWrite: false }));
  marker.rotation.x = -Math.PI / 2;
  marker.visible = false;
  scene.add(marker);

  // a faint ring under the mouse shows where a click on the guideline would go
  const ghost = new THREE.Mesh(marker.geometry, lit(null, { color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false }));
  ghost.rotation.x = -Math.PI / 2;
  ghost.visible = false;
  scene.add(ghost);
  function preview(spot) {
    if (!spot && !ghost.visible) return;
    ghost.visible = !!spot;
    if (spot) ghost.position.set(spot.x, 0.026, spot.z);
    dirty = true;
  }

  function walkTo(to, look) {
    if (reduced.matches) { pos.x = to.x; pos.z = to.z; path = []; } else path = route(pos, { x: to.x, z: to.z });
    arrive = look || null;
    steer = path.length > 0;
    if (look && reduced.matches) { turnTo(look.yaw); goalPitch = look.pitch; yaw = goalYaw; pitch = goalPitch; }
    dirty = true;
  }
  function stop() { path = []; steer = false; arrive = null; marker.visible = false; }

  // ---- overlay controls ----
  const wrap = container.closest('.bar3d-wrap') || container;
  const make = (parent, tag, cls, html) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (html) node.innerHTML = html;
    parent.appendChild(node);
    return node;
  };
  const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const ICONS = {
    forward: 'M12 19V5M5 12l7-7 7 7',
    back: 'M12 5v14M5 12l7 7 7-7',
    left: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
    right: 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14',
    full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
    exit: 'M6 6l12 12M18 6 6 18',
    help: 'M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4M12 18h.01',
  };
  const button = (parent, cls, label, html, onClick) => {
    const b = make(parent, 'button', cls, html);
    b.type = 'button';
    if (label) { b.setAttribute('aria-label', label); b.title = label; }
    if (onClick) b.addEventListener('click', onClick);
    return b;
  };

  const topBar = make(wrap, 'div', 'b3d-top');
  const nav = make(topBar, 'div', 'b3d-views b3d-panel');
  nav.setAttribute('role', 'group');
  nav.setAttribute('aria-label', 'Ir a una zona del bar');
  const viewButtons = Object.values(VIEWS).map((v) => button(nav, '', '', v.label, () => {
    marker.visible = false; zoom = 1; applyFov(); walkTo(v, v); markView(v);
  }));
  // the zone last chosen stays lit until the visitor wanders off on their own
  function markView(v) {
    viewButtons.forEach((b) => b.setAttribute('aria-pressed', String(!!v && b.textContent === v.label)));
  }
  markView(VIEWS.entrada);

  const tools = make(topBar, 'div', 'b3d-tools b3d-panel');
  const mapBtn = button(tools, '', 'Plano del bar', icon(ICONS.map), () => showMap(map.hidden));
  const helpBtn = button(tools, '', 'Cómo moverse', icon(ICONS.help), () => toggle(help));
  const fullBtn = button(tools, '', 'Pantalla completa', icon(ICONS.full), () => setFull(!wrap.classList.contains('bar3d-full')));

  const help = make(wrap, 'div', 'b3d-help b3d-sheet', `
    <h4>Cómo moverse</h4>
    <dl>
      <dt>Arrastrar</dt><dd>mirar alrededor</dd>
      <dt>Clic en la línea, el piso o el plano</dt><dd>caminar hasta ahí</dd>
      <dt>W A S D · ↑ ↓</dt><dd>caminar</dd>
      <dt>← →</dt><dd>girar</dd>
      <dt>+ −</dt><dd>acercar y alejar</dd>
      <dt>Clic en una mesa o su número</dt><dd>reservarla</dd>
    </dl>`);
  help.hidden = true;

  // every bookable table and its state, one click from booking
  const drawer = make(wrap, 'div', 'b3d-drawer b3d-sheet', '<h4>Elige tu mesa</h4><p><i></i>Libre <i class="taken"></i>Reservada</p>');
  drawer.id = 'b3d-drawer';
  drawer.hidden = true;
  const choices = new Map();
  [['Mesas', /mesa/i], ['Sofás', /sof/i], ['Barra', /barra/i]].forEach(([title, kind]) => {
    const group = [...bookable.values()].filter((e) => kind.test(e.table.label))
      .sort((a, b) => a.table.label.localeCompare(b.table.label, 'es', { numeric: true }));
    if (!group.length) return;
    const head = document.createElement('h5');
    head.textContent = title;
    const grid = document.createElement('div');
    drawer.insertBefore(head, drawer.lastElementChild);
    drawer.insertBefore(grid, drawer.lastElementChild);
    group.forEach((entry) => choices.set(entry.table.id,
      button(grid, '', '', escapeHtml(entry.table.label), () => { toggle(null); goToTable(entry); openReservation(entry.table); })));
  });

  const bottomBar = make(wrap, 'div', 'b3d-bottom');
  const dpad = make(bottomBar, 'div', 'b3d-move b3d-panel');
  // held down to keep going; a keyboard press takes one step
  const holdButton = (cls, label, shape, code) => {
    const b = button(dpad, cls, label, icon(shape));
    const up = () => held.delete(code);
    b.addEventListener('pointerdown', (e) => { if (e.button > 0) return; b.setPointerCapture(e.pointerId); stop(); markView(null); held.add(code); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => b.addEventListener(t, up));
    b.addEventListener('click', (e) => { if (e.detail) return; stop(); markView(null); held.add(code); setTimeout(up, 250); });
  };
  holdButton('b3d-turn-l', 'Girar a la izquierda', ICONS.left, 'ArrowLeft');
  holdButton('b3d-fwd', 'Avanzar', ICONS.forward, 'ArrowUp');
  holdButton('b3d-turn-r', 'Girar a la derecha', ICONS.right, 'ArrowRight');
  holdButton('b3d-back', 'Retroceder', ICONS.back, 'ArrowDown');

  const reserveBtn = button(bottomBar, 'b3d-reserve', '', 'Reservar mesa', () => toggle(drawer));
  reserveBtn.setAttribute('aria-controls', drawer.id);

  const zoomBox = make(bottomBar, 'div', 'b3d-zoom b3d-panel');
  const zoomBy = (k) => { zoom = Math.min(1.8, Math.max(0.85, zoom * k)); applyFov(); };
  button(zoomBox, '', 'Acercar', icon(ICONS.plus), () => zoomBy(1.2));
  button(zoomBox, '', 'Alejar', icon(ICONS.minus), () => zoomBy(1 / 1.2));

  // one sheet open at a time; toggle(null) closes both
  function toggle(sheet) {
    const open = sheet?.hidden;
    [[help, helpBtn], [drawer, reserveBtn]].forEach(([s, opener]) => {
      s.hidden = !(s === sheet && open);
      opener.setAttribute('aria-expanded', String(!s.hidden));
    });
  }
  toggle(null);

  const toast = make(wrap, 'div', 'b3d-toast');
  toast.setAttribute('role', 'status');
  let toastTimer = 0;
  function say(text) {
    toast.textContent = text;
    toast.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('on'), 2600);
  }

  // a number floating over each bookable table: always clickable, even far away
  const pinLayer = make(container, 'div', 'b3d-pins');
  const pins = [...bookable.values()].map((entry) => {
    const label = String(entry.table.label);
    const node = button(pinLayer, 'b3d-pin', '', codeOf(label), () => { toggle(null); openReservation(entry.table); });
    node.addEventListener('pointerenter', () => { hovered = entry; repaint(); });
    node.addEventListener('pointerleave', () => { hovered = null; repaint(); });
    return { entry, node, at: new THREE.Vector3(), far: 0 };
  });
  // is a wall between the visitor and that spot?
  const side = (px, pz, qx, qz, rx, rz) => Math.sign((qx - px) * (rz - pz) - (qz - pz) * (rx - px));
  const walled = (x, z) => OUTLINE.some(([ax, az], i) => {
    const [bx, bz] = OUTLINE[(i + 1) % OUTLINE.length];
    return side(pos.x, pos.z, x, z, ax, az) * side(pos.x, pos.z, x, z, bx, bz) < 0
      && side(ax, az, bx, bz, pos.x, pos.z) * side(ax, az, bx, bz, x, z) < 0;
  });
  function placePins() {
    const w = container.clientWidth, h = container.clientHeight;
    camera.updateMatrixWorld();
    const placed = [];
    pins.forEach((pin) => {
      const { x, y, z } = pin.entry.top.position;
      pin.far = Math.hypot(x - pos.x, z - pos.z);
      pin.at.set(x, y + 0.4, z).project(camera);
    });
    [...pins].sort((a, b) => a.far - b.far).forEach(({ node, at, far, entry }) => {
      const sx = ((at.x + 1) / 2) * w;
      const anchor = ((1 - at.y) / 2) * h;
      let sy = anchor;
      const { x, z } = entry.top.position;
      let show = at.z < 1 && sx > 0 && sx < w && sy > 0 && sy < h && !walled(x, z);
      // far tables line up behind near ones: lift a covered number above the rest
      for (let i = 0; show && placed.some(([px, py]) => Math.abs(px - sx) < 34 && Math.abs(py - sy) < 34); i++) {
        if (i === 10) show = false;
        sy -= 17;
      }
      node.hidden = !show;
      if (!show) return;
      placed.push([sx, sy]);
      // a stem back down to the table, longer when the number had to be lifted
      node.style.setProperty('--stem', `${anchor - sy + 10}px`);
      node.classList.toggle('far', far > 5);
      node.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -100%)`;
      node.style.zIndex = String(100 - Math.round(far * 4));
    });
  }

  // walk up to a table and look at it
  function goToTable(entry) {
    const table = entry.top.position;
    const booth = table.x > 2 && table.y < 1;          // reached from the aisle
    const nook = table.x < NOOK.front;                 // from the nook's opening
    const goal = { x: table.x + (booth ? -1.15 : nook ? 1.15 : 0), z: table.z + (booth || nook ? 0 : 1.1) };
    if (table.y > 1) { goal.x = 0.2; goal.z = table.z + 0.5; }
    goTo(goal, { yaw: Math.atan2(goal.x - table.x, goal.z - table.z), pitch: table.y > 1 ? -0.3 : -0.5 });
  }
  function goTo(goal, look) {
    if (blocked(goal.x, goal.z)) {
      const i = nearestFree(goal.x, goal.z);
      goal.x = cellX(i % COLS); goal.z = cellZ((i / COLS) | 0);
    }
    marker.position.set(goal.x, 0.02, goal.z);
    marker.visible = true;
    markView(null);
    walkTo(goal, look);
  }

  function setFull(on) {
    wrap.classList.toggle('bar3d-full', on);
    document.documentElement.style.overflow = on ? 'hidden' : '';
    el.style.touchAction = on ? 'none' : 'pan-y';
    fullBtn.innerHTML = icon(on ? ICONS.exit : ICONS.full);
    fullBtn.title = on ? 'Salir de pantalla completa' : 'Pantalla completa';
    fullBtn.setAttribute('aria-label', fullBtn.title);
    resize();
  }
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape') return;
    if (document.querySelector('.rsv-overlay')) closeModal();
    else if (!help.hidden || !drawer.hidden) toggle(null);
    else if (wrap.classList.contains('bar3d-full')) setFull(false);
  });

  // ---- pointer: drag to look, tap to walk or reserve, pinch to zoom ----
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const fingers = new Map();
  let tap = null, pinch = 0;

  function aim(e) {
    const r = el.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    camera.updateMatrixWorld();
    ray.setFromCamera(ndc, camera);
  }
  // Where on the guideline the pointer is, if it is on it at all.
  function stepAt() {
    const hit = ray.intersectObject(floor, false)[0];
    if (!hit) return null;
    const near = onGuide(hit.point.x, hit.point.z);
    return near.d <= GUIDE_REACH ? near : null;
  }
  // Which table is under the pointer. The top or sign actually seen there wins;
  // then the guideline, which only ever walks; failing that (a stool, the legs, a
  // near miss) the table whose middle is closest to the line of sight. `other` is
  // a table that can't be booked, `walk` a spot on the guideline.
  function pick(e) {
    aim(e);
    // the sign of a free table is hidden and must not catch clicks
    const seen = ray.intersectObjects(solids, false).find(({ object }) => object.visible);
    if (seen) return { entry: seen.object.userData.entry || null, other: !seen.object.userData.entry };
    const walk = stepAt();
    if (walk) return { entry: null, other: false, walk };
    let entry = null, best = Infinity;
    ray.intersectObjects(targets, false).forEach(({ object }) => {
      const d = ray.ray.distanceToPoint(object.position);
      if (d < best) { best = d; entry = object.userData.entry; }
    });
    return { entry, other: false };
  }
  const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };

  el.style.cursor = 'grab';
  el.style.touchAction = 'pan-y';        // vertical swipes keep scrolling the page
  el.tabIndex = 0;
  el.setAttribute('aria-label', 'Vista 3D del bar. Flechas o W A S D para caminar. El botón Reservar mesa lista todas las mesas.');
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
      const { entry: next, walk } = pick(e);
      if (next !== hovered) { hovered = next; repaint(); }
      el.style.cursor = next || walk ? 'pointer' : 'grab';
      el.title = next ? `${next.table.label}: ${Number(next.table.reservedTonight) > 0 ? 'reservada' : 'libre, clic para reservar'}` : walk ? 'Caminar hasta aquí' : '';
      preview(walk);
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
    steer = false; arrive = null;          // the visitor is looking: leave the camera be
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
    toggle(null);
    const { entry, other, walk } = pick(e);
    preview(null);
    if (entry) { stop(); openReservation(entry.table); return; }
    if (walk) { goTo({ x: walk.x, z: walk.z }); return; }
    if (other) say('Esta mesa no se reserva en línea. Las reservables tienen un número.');
    aim(e);
    const hit = ray.intersectObject(floor, false)[0];
    if (!hit) return;
    // a tap on furniture walks to the closest free spot beside it
    let { x, z } = hit.point;
    if (blocked(x, z)) { const i = nearestFree(x, z); x = cellX(i % COLS); z = cellZ((i / COLS) | 0); }
    goTo({ x, z });
  }
  pinLayer.addEventListener('wheel', (e) => {
    if (!wrap.classList.contains('bar3d-full')) return;
    e.preventDefault();
    zoomBy(Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });
  el.addEventListener('pointerleave', () => preview(null));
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
  // keys work while the pointer is over the bar, not only after a click in it
  let over = false;
  wrap.addEventListener('pointerenter', () => { over = true; });
  wrap.addEventListener('pointerleave', () => { over = false; });
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const zoomKey = { Equal: 1.2, NumpadAdd: 1.2, Minus: 1 / 1.2, NumpadSubtract: 1 / 1.2 }[e.code];
    if (!zoomKey && !(e.code in WALK_CODES) && !(e.code in TURN_CODES)) return;
    if (document.querySelector('.rsv-overlay') || e.target.closest?.('input, select, textarea, [contenteditable]')) return;
    if (!over && !wrap.contains(document.activeElement) && !wrap.classList.contains('bar3d-full')) return;
    e.preventDefault();
    if (zoomKey) { zoomBy(zoomKey); return; }
    held.add(e.code);
    stop();
    markView(null);
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => held.clear());

  // glide round what is in the way instead of sticking to it
  function step(dx, dz) {
    for (const a of [0, 0.5, -0.5, 1, -1, 1.4, -1.4]) {
      const c = Math.cos(a), k = Math.sin(a);
      const x = pos.x + (dx * c - dz * k) * c, z = pos.z + (dx * k + dz * c) * c;
      if (!blocked(x, z)) { pos.x = x; pos.z = z; return; }
    }
  }
  const forward = (f, s, dist) => step(
    (-Math.sin(yaw) * f + Math.cos(yaw) * s) * dist,
    (-Math.cos(yaw) * f - Math.sin(yaw) * s) * dist,
  );
  function move(dt) {
    let moving = false;
    held.forEach((code) => {
      moving = true;
      if (code in TURN_CODES) { goalYaw += TURN_CODES[code] * dt * 1.8; return; }
      const [f, s] = WALK_CODES[code];
      forward(f, s, WALK * 0.75 * dt);
    });
    if (stick.x || stick.y) {
      moving = true;
      goalYaw -= stick.x * Math.abs(stick.x) * dt * 2.2;
      if (stick.y) forward(stick.y, 0, WALK * 0.75 * dt);
    }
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
      if (steer) {
        let left = 0, from = pos, ahead = null;
        path.forEach((p) => {
          left += Math.hypot(p.x - from.x, p.z - from.z); from = p;
          if (!ahead && left > 0.7) ahead = p;
        });
        // the last stretch turns towards what we came to see
        if (arrive && left < 1.8) { turnTo(arrive.yaw); goalPitch = arrive.pitch; }
        else if (ahead) { turnTo(Math.atan2(pos.x - ahead.x, pos.z - ahead.z)); goalPitch = -0.14; }
      }
    } else {
      if (arrive) { turnTo(arrive.yaw); goalPitch = arrive.pitch; arrive = null; moving = true; }
      steer = false;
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

  // ---- thumb stick, so a phone can walk without aiming at the floor ----
  const pad = document.createElement('div');
  pad.className = 'bar3d-stick';
  pad.setAttribute('aria-hidden', 'true');   // keyboard users have the arrows
  pad.innerHTML = '<i></i>';
  wrap.appendChild(pad);
  const knob = pad.firstChild;
  let thumb = null;
  const push = (e) => {
    const r = pad.getBoundingClientRect(), max = r.width / 2 - 14;
    let x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    const d = Math.hypot(x, y);
    if (d > max) { x *= max / d; y *= max / d; }
    knob.style.transform = `translate(${x}px, ${y}px)`;
    // a small dead zone, so walking straight is easy
    const axis = (v) => (Math.abs(v) < 0.22 ? 0 : v);
    stick.x = axis(x / max); stick.y = -axis(y / max);
  };
  const letGo = () => { thumb = null; stick.x = stick.y = 0; knob.style.transform = ''; };
  pad.addEventListener('pointerdown', (e) => { thumb = e.pointerId; pad.setPointerCapture(thumb); stop(); markView(null); push(e); e.preventDefault(); });
  pad.addEventListener('pointermove', (e) => { if (e.pointerId === thumb) push(e); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => pad.addEventListener(t, letGo));

  // ---- floor map: where you are, which tables are taken, tap to go there ----
  const MAP = { x0: -5.1, x1: 3.6, z0: -7.6, z1: 7.7 };
  const map = document.createElement('canvas');
  map.className = 'bar3d-map';
  map.setAttribute('role', 'img');
  map.setAttribute('aria-label', 'Plano del bar. Toca un lugar para ir.');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  map.width = Math.round(150 * dpr);
  map.height = Math.round((150 * (MAP.z1 - MAP.z0)) / (MAP.x1 - MAP.x0) * dpr);
  wrap.appendChild(map);
  const K = map.width / (MAP.x1 - MAP.x0);
  const mx = (x) => (x - MAP.x0) * K, mz = (z) => (z - MAP.z0) * K;
  const plan = document.createElement('canvas');    // everything that doesn't move
  plan.width = map.width; plan.height = map.height;
  function drawMap() {
    const g = plan.getContext('2d');
    g.clearRect(0, 0, plan.width, plan.height);
    g.beginPath();
    OUTLINE.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](mx(x), mz(z)));
    g.closePath();
    g.fillStyle = 'rgba(13,13,15,0.86)'; g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = dpr; g.stroke();
    const area = (x0, x1, z0, z1, color, text) => {
      g.fillStyle = color; g.fillRect(mx(x0), mz(z0), (x1 - x0) * K, (z1 - z0) * K);
      if (!text) return;
      g.fillStyle = '#e8e4d8'; g.font = `600 ${9 * dpr}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, mx((x0 + x1) / 2), mz((z0 + z1) / 2));
    };
    area(-1.8, 2.36, -7.5, -6.05, '#1d3b66', 'Escenario');
    area(1.15, 2.2, 2.0, 7.6, '#2f5a3a', 'Barra');
    area(2.0, 3.5, -5.49, 0.41, '#5a1d22');
    area(-4.85, -4.2, 1.45, 4.75, '#5a1d22');
    ROUNDS.forEach(([x, z]) => { g.beginPath(); g.arc(mx(x), mz(z), 0.22 * K, 0, 7); g.fillStyle = '#6b5236'; g.fill(); });
    g.setLineDash([3 * dpr, 2 * dpr]);
    g.strokeStyle = 'rgba(255,214,10,0.75)'; g.lineWidth = 1.5 * dpr;
    GUIDE.forEach((line) => {
      g.beginPath();
      line.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](mx(x), mz(z)));
      g.stroke();
    });
    g.setLineDash([]);
    bookable.forEach((entry) => {
      const { x, z } = entry.top.position;
      const taken = Number(entry.table.reservedTonight) > 0;
      g.beginPath(); g.arc(mx(x), mz(z), 0.36 * K, 0, 7);
      g.fillStyle = taken ? '#d0101c' : '#ffd60a'; g.fill();
      g.fillStyle = taken ? '#fff' : '#17151a';
      g.font = `700 ${8 * dpr}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      const label = String(entry.table.label);
      g.fillText(codeOf(label), mx(x), mz(z) + dpr * 0.5);
    });
    mapKey = '';
    dirty = true;
  }
  let mapKey = '';
  function moveMarker() {
    const key = `${pos.x.toFixed(2)},${pos.z.toFixed(2)},${yaw.toFixed(2)}`;
    if (key === mapKey) return;
    mapKey = key;
    const g = map.getContext('2d');
    g.clearRect(0, 0, map.width, map.height);
    g.drawImage(plan, 0, 0);
    g.save();
    g.translate(mx(pos.x), mz(pos.z));
    g.rotate(-yaw);
    g.fillStyle = 'rgba(80,200,255,0.3)';
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 1.5 * K, -Math.PI * 0.76, -Math.PI * 0.24); g.fill();
    g.beginPath(); g.arc(0, 0, 4 * dpr, 0, 7); g.fillStyle = '#50c8ff'; g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 1.5 * dpr; g.stroke();
    g.restore();
  }
  map.addEventListener('click', (e) => {
    const r = map.getBoundingClientRect();
    const x = MAP.x0 + ((e.clientX - r.left) / r.width) * (MAP.x1 - MAP.x0);
    const z = MAP.z0 + ((e.clientY - r.top) / r.height) * (MAP.z1 - MAP.z0);
    // near a table number: go and stand by it, looking at it
    let table = null, best = 0.75;
    bookable.forEach((entry) => {
      const d = Math.hypot(entry.top.position.x - x, entry.top.position.z - z);
      if (d < best) { best = d; table = entry; }
    });
    if (table) goToTable(table);
    else goTo({ x, z });
  });
  function showMap(on) { map.hidden = !on; mapBtn.setAttribute('aria-pressed', String(on)); }
  showMap(container.clientWidth >= 700 && window.innerHeight >= 600);   // no room on a phone
  repaint();

  // the how-to line makes way once the visitor is moving
  const hint = wrap.querySelector('.bar3d-hint');
  const learnt = () => setTimeout(() => hint?.classList.add('bar3d-hint-done'), 2500);
  [el, pad, map, bottomBar].forEach((target) => target.addEventListener('pointerdown', learnt, { once: true }));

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
    turnNotices();
    moveMarker();
    placePins();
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

// Interactive 3D recreation of Moe Taberna for the landing page.
// Built on the vendored three.js module (./vendor/three.module.min.js) and
// laid out to the owner's floor plan of the real bar:
//
//        back wall (z-)  ┌ office ┬──────── BAR WALL ────────┐
//                        │        │  L-shaped counter + stools│
//        left wall (x-)  │ STAGE  │  (back-bar, coolers, neon)│
//                        │ (kit + │   ○ ○ ○ ○ ○ ○  ← barrow   │
//                        │  neon) │                           │
//                        ├────────┤        ▣ ▣  ← high tables │
//                        │ W.C    │  ▣ ▣                      │
//        front (z+)      └ W.C ───┴──── COUCH ────┬ TV ───────┘
//
//   · left  → raised stage with the magenta-lit drum kit and the yellow
//             "Moe" neon on the wall behind it
//   · back  → bar wall: shelves, glowing beer coolers, neon signs, and the
//             L-shaped counter with its row of chrome stools
//   · front → long red couch against the wall; entrance / W.C block with the
//             beer-mug mural and the "CHEERS!" neon on the left
//   · floor → light tile, X-leg trestle tables with number tents, sanitiser
//             bottles and black leather ottomans
// Every table is a raycast target — tapping one opens the table-reservation
// form, which posts to the API.
//
// Controls: drag to orbit, wheel / pinch to zoom. No external control module;
// a compact spherical-orbit implementation lives below.

// Loaded on demand: 170 KB that phones only need once they reach the 3D bar.
let THREE;

const VENUE_SLUG = 'moetaberna';
const API_BASE = '/api';

// Fallback layout used when the API can't be reached (offline preview / dev),
// so the scene and its click targets always work.
const FALLBACK_TABLES = [
  { id: 'local-1', label: 'Mesa 1' }, { id: 'local-2', label: 'Mesa 2' },
  { id: 'local-3', label: 'Mesa 3' }, { id: 'local-4', label: 'Mesa 4' },
  { id: 'local-5', label: 'Mesa 5' }, { id: 'local-6', label: 'Mesa 6' },
  { id: 'local-7', label: 'Mesa 7' }, { id: 'local-8', label: 'Mesa 8' },
  { id: 'local-9', label: 'Barra 1' }, { id: 'local-10', label: 'Barra 2' },
];

const PALETTE = {
  bg: 0x0a0a0c,
  wall: 0x1b1a1c,
  brick: 0x55291f,
  wood: 0x8a5c2e,        // table tops
  woodWarm: 0x9c6a34,    // trestle legs
  woodDark: 0x4a3220,    // bar top / wainscot
  plank: 0x6e4a28,       // entrance / W.C panelling
  tile: 0xbdbab2,
  tileLine: 0x8d8a83,
  black: 0x101012,
  chrome: 0xc9ccd2,
  red: 0xa32233,         // leather couch / stools / banquettes
  redDeep: 0x7d1a28,
  gold: 0xffd60a,        // Moe neon
  amber: 0xffb43c,
  magenta: 0xff2e7e,
  violet: 0x9a3cff,
  green: 0x2bd66b,       // bar under-glow / coolers
  cream: 0xf3e6c8,
};

// Room footprint (metres-ish): 16 wide × 12 deep, matching the plan's ratio.
const ROOM = { halfW: 8, zFront: 6.2, zBack: -6.2, height: 4.1 };

// Table positions taken from the plan: a 2×2 block in front of the stage, two
// high tables on the right, one by the couch, one round table, and the two
// "Barra" spots at the end of the counter.
const TABLE_SPOTS = [
  [-4.4, -2.2], [-2.0, -2.2], [-4.4, 0.2], [-2.0, 0.2],
  [1.4, 0.4], [4.4, 0.4],
  [-0.6, 3.4], [-3.6, 3.6],
  [0.2, -1.4], [3.2, -1.6],
];

export async function initBarScene(container) {
  THREE ??= await import('./vendor/three.module.min.js');
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.bg);
  scene.fog = new THREE.Fog(PALETTE.bg, 15, 38);

  const camera = new THREE.PerspectiveCamera(55, container.clientWidth / container.clientHeight, 0.1, 120);

  // ---- spherical orbit camera ----
  // Kept inside the room shell so orbiting never shows the black void outside.
  const target = new THREE.Vector3(-0.6, 1.2, -0.8);
  const orbit = { theta: 0.42, phi: 1.28, radius: 9.4 };
  const LIMITS = { phiMin: 0.55, phiMax: 1.45, rMin: 4.5, rMax: 14 };
  const INSIDE = { x: ROOM.halfW - 0.8, zFront: ROOM.zFront - 0.8, zBack: ROOM.zBack + 0.9, yMin: 1.0, yMax: ROOM.height - 0.4 };
  function applyCamera() {
    orbit.phi = Math.min(LIMITS.phiMax, Math.max(LIMITS.phiMin, orbit.phi));
    orbit.radius = Math.min(LIMITS.rMax, Math.max(LIMITS.rMin, orbit.radius));
    const sp = Math.sin(orbit.phi), cp = Math.cos(orbit.phi);
    const x = target.x + orbit.radius * sp * Math.sin(orbit.theta);
    const y = target.y + orbit.radius * cp;
    const z = target.z + orbit.radius * sp * Math.cos(orbit.theta);
    camera.position.set(
      Math.min(INSIDE.x, Math.max(-INSIDE.x, x)),
      Math.min(INSIDE.yMax, Math.max(INSIDE.yMin, y)),
      Math.min(INSIDE.zFront, Math.max(INSIDE.zBack, z)),
    );
    camera.lookAt(target);
  }
  applyCamera();

  // ---- shared materials + helpers ----
  const M = {
    wall: new THREE.MeshStandardMaterial({ color: PALETTE.wall, roughness: 0.95 }),
    brick: new THREE.MeshStandardMaterial({ color: PALETTE.brick, roughness: 0.95 }),
    plank: new THREE.MeshStandardMaterial({ color: PALETTE.plank, roughness: 0.85 }),
    wood: new THREE.MeshStandardMaterial({ color: PALETTE.wood, roughness: 0.5 }),
    woodWarm: new THREE.MeshStandardMaterial({ color: PALETTE.woodWarm, roughness: 0.65 }),
    woodDark: new THREE.MeshStandardMaterial({ color: PALETTE.woodDark, roughness: 0.6 }),
    black: new THREE.MeshStandardMaterial({ color: PALETTE.black, roughness: 0.8 }),
    leather: new THREE.MeshStandardMaterial({ color: PALETTE.red, roughness: 0.55 }),
    leatherDeep: new THREE.MeshStandardMaterial({ color: PALETTE.redDeep, roughness: 0.6 }),
    chrome: new THREE.MeshStandardMaterial({ color: PALETTE.chrome, roughness: 0.25, metalness: 0.85 }),
    tile: new THREE.MeshStandardMaterial({ color: PALETTE.tile, roughness: 0.45, metalness: 0.05 }),
    ottoman: new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.7 }),
    goldTrim: new THREE.MeshStandardMaterial({ color: 0xb98a2a, roughness: 0.5, metalness: 0.5 }),
  };
  const glow = (hex, opacity = 0.9) => new THREE.MeshBasicMaterial({
    color: hex, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const box = (w, h, d, mat) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  const cyl = (rt, rb, h, mat, seg = 20) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  const add = (mesh, x, y, z) => { mesh.position.set(x, y, z); scene.add(mesh); return mesh; };

  // ---- lighting ----
  scene.add(new THREE.AmbientLight(0x50505a, 0.6));
  scene.add(new THREE.HemisphereLight(0x3a3a4a, 0x1a1208, 0.45));

  const key = new THREE.DirectionalLight(0xffe3b8, 0.5);
  key.position.set(6, 8, 9);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -12; key.shadow.camera.right = 12;
  key.shadow.camera.top = 12; key.shadow.camera.bottom = -12;
  scene.add(key);

  // stage: magenta wash from the room side + a purple pool on the kit
  const stageSpot = new THREE.SpotLight(PALETTE.magenta, 150, 16, Math.PI / 5, 0.5, 1.6);
  stageSpot.position.set(-3.2, 3.7, -0.6);
  stageSpot.target.position.set(-6.9, 0.7, -0.7);
  scene.add(stageSpot, stageSpot.target);
  const stageGlowLight = new THREE.PointLight(PALETTE.violet, 45, 12, 2);
  stageGlowLight.position.set(-6.4, 1.7, -0.7);
  scene.add(stageGlowLight);

  // bar: warm ceiling wash + green under-counter spill
  const barLight = new THREE.PointLight(PALETTE.amber, 55, 15, 2);
  barLight.position.set(4.6, 3.1, -3.0);
  scene.add(barLight);
  const barGreen = new THREE.PointLight(PALETTE.green, 20, 8, 2);
  barGreen.position.set(4.4, 0.6, -3.2);
  scene.add(barGreen);

  // entrance / W.C block: amber glow off the "CHEERS!" neon
  const entranceLight = new THREE.PointLight(0xff8a3c, 28, 12, 2);
  entranceLight.position.set(-4.2, 2.8, 4.4);
  scene.add(entranceLight);

  const width = ROOM.halfW * 2, depth = ROOM.zFront - ROOM.zBack;
  const zMid = (ROOM.zFront + ROOM.zBack) / 2;

  // ---- floor: light tile with a grout grid ----
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), M.tile);
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = zMid;
  floor.receiveShadow = true;
  scene.add(floor);
  const groutMat = new THREE.MeshStandardMaterial({ color: PALETTE.tileLine, roughness: 0.8 });
  for (let i = 0; i <= 15; i++) {
    const strip = box(0.05, 0.012, depth, groutMat);
    strip.position.set(-ROOM.halfW + (i * width) / 15, 0.006, zMid);
    scene.add(strip);
  }
  for (let i = 0; i <= 11; i++) {
    const strip = box(width, 0.012, 0.05, groutMat);
    strip.position.set(0, 0.006, ROOM.zBack + (i * depth) / 11);
    scene.add(strip);
  }

  // ---- shell ----
  add(box(width, ROOM.height, 0.4, M.wall), 0, ROOM.height / 2, ROOM.zBack);      // back (bar wall)
  add(box(width, ROOM.height, 0.4, M.wall), 0, ROOM.height / 2, ROOM.zFront);      // front (couch wall)
  add(box(0.4, ROOM.height, depth, M.wall), -ROOM.halfW, ROOM.height / 2, zMid);   // left (stage wall)
  add(box(0.4, ROOM.height, depth, M.wall), ROOM.halfW, ROOM.height / 2, zMid);    // right

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), new THREE.MeshStandardMaterial({ color: 0x0f0f11, roughness: 1 }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, ROOM.height, zMid);
  scene.add(ceiling);
  const panelMat = glow(0xfff0cf, 0.3);
  [[-3.4, -1.4], [3.0, -0.4], [-1.0, 3.0], [5.0, 2.6]].forEach(([x, z]) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55), panelMat);
    p.rotation.x = Math.PI / 2;
    p.position.set(x, ROOM.height - 0.06, z);
    scene.add(p);
  });

  // ---- STAGE along the left wall ----
  const stage = add(box(2.1, 0.4, 6.0, new THREE.MeshStandardMaterial({ color: 0x1d1712, roughness: 0.8 })), -6.95, 0.2, -0.7);
  stage.receiveShadow = true;
  const stageLip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 6.0), glow(PALETTE.magenta, 0.85));
  add(stageLip, -5.9, 0.42, -0.7);

  // yellow "Moe" neon on the stage wall (additive wordmark: dark bg drops out)
  const wordmarkTex = await new Promise((resolve) => {
    new THREE.TextureLoader().load('/assets/wordmark.webp?v=3', (tex) => { tex.colorSpace = THREE.SRGBColorSpace; resolve(tex); }, undefined, () => resolve(null));
  });
  const neonAspect = 970 / 1600;
  const neonMat = new THREE.MeshBasicMaterial({ map: wordmarkTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const neon = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4 * neonAspect), neonMat);
  neon.rotation.y = Math.PI / 2;
  neon.position.set(-7.62, 2.85, -0.7);
  scene.add(neon);

  // drum kit, facing into the room (+X)
  const shellMat = new THREE.MeshStandardMaterial({ color: 0x6d1233, roughness: 0.35, metalness: 0.35, emissive: 0x4a0c34, emissiveIntensity: 1.1 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd9b44a, roughness: 0.32, metalness: 0.85 });
  const stick = new THREE.MeshStandardMaterial({ color: 0x1a1a1d, roughness: 0.6, metalness: 0.4 });
  const standOf = (x, y, z, h) => { const s = cyl(0.028, 0.045, h, stick, 8); s.position.set(x, y, z); scene.add(s); return s; };

  const kick = cyl(0.56, 0.56, 0.52, shellMat, 28);
  kick.rotation.z = Math.PI / 2;
  kick.position.set(-7.1, 1.0, -0.7);
  kick.castShadow = true;
  scene.add(kick);
  const kickHead = new THREE.Mesh(new THREE.CircleGeometry(0.53, 28), new THREE.MeshStandardMaterial({
    color: 0xf1e6d8, roughness: 0.7, emissive: 0x5a1a44, emissiveIntensity: 0.7,
  }));
  kickHead.rotation.y = Math.PI / 2;
  kickHead.position.set(-6.83, 1.0, -0.7);
  scene.add(kickHead);

  const tomGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.34, 22);
  [[-7.2, 1.56, -1.3], [-7.2, 1.56, -0.1]].forEach(([x, y, z]) => {
    const tom = new THREE.Mesh(tomGeo, shellMat);
    tom.position.set(x, y, z);
    tom.rotation.x = 0.2;
    tom.rotation.z = -0.18;
    scene.add(tom);
  });
  const floorTom = cyl(0.32, 0.32, 0.44, shellMat, 22);
  floorTom.position.set(-6.75, 0.94, 0.6);
  scene.add(floorTom);
  const snare = cyl(0.24, 0.24, 0.22, new THREE.MeshStandardMaterial({ color: 0xb9bec6, roughness: 0.3, metalness: 0.8 }), 22);
  snare.position.set(-6.6, 0.94, -1.75);
  scene.add(snare);
  const throne = cyl(0.24, 0.22, 0.14, M.ottoman, 18);
  throne.position.set(-7.5, 0.62, -0.7);
  scene.add(throne);
  standOf(-7.5, 0.31, -0.7, 0.62);

  const cymGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.025, 26);
  [[-7.35, 1.7, -2.3, 1.0], [-7.35, 1.6, 0.95, 0.85]].forEach(([x, y, z, h]) => {
    const c = new THREE.Mesh(cymGeo, brass);
    c.position.set(x, y, z);
    c.rotation.x = 0.16;
    scene.add(c);
    standOf(x, 0.4 + h / 2 + 0.2, z, h + 0.4);
  });
  const hh = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.02, 22), brass);
  hh.position.set(-6.85, 1.05, -2.0);
  hh.rotation.x = 0.08;
  scene.add(hh);
  standOf(-6.85, 0.65, -2.0, 1.3);

  // mic stand at the stage edge
  standOf(-6.1, 0.95, -0.7, 1.4);
  const mic = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 10), stick);
  mic.position.set(-6.05, 1.68, -0.7);
  scene.add(mic);

  // PA stacks at both ends of the stage + amp rack
  const paMat = new THREE.MeshStandardMaterial({ color: 0x121214, roughness: 0.9 });
  [[-6.4, -3.4], [-6.4, 2.0]].forEach(([x, z]) => {
    const s = box(0.7, 1.15, 0.85, paMat); s.position.set(x, 0.98, z); s.castShadow = true; scene.add(s);
    const t = box(0.7, 0.45, 0.85, paMat); t.position.set(x, 1.78, z); scene.add(t);
  });
  add(box(0.8, 0.55, 0.6, paMat), -6.6, 0.68, 3.0);

  // ---- BAR WALL (back, right half): back bar, coolers, neon ----
  const barX0 = 0.6, barX1 = 7.7, barCX = (barX0 + barX1) / 2, barW = barX1 - barX0;
  add(box(barW, 0.9, 0.9, M.woodDark), barCX, 0.45, -5.6);                 // back bar counter
  add(box(barW + 0.2, 0.08, 1.0, M.woodWarm), barCX, 0.92, -5.6);          // its top
  add(box(barW, 0.06, 0.4, M.woodWarm), barCX, 1.8, -5.75);                // shelf 1
  add(box(barW, 0.06, 0.4, M.woodWarm), barCX, 2.4, -5.75);                // shelf 2

  // "BAR WALL" panel behind the shelves
  add(box(barW, 1.5, 0.12, M.brick), barCX, 2.6, -5.94);

  const bottleColors = [0x2f7d3a, 0x7a3b12, 0x1f4f8c, 0x8c1f2f, 0xb98a2a];
  for (let i = 0; i < 22; i++) {
    const b = cyl(0.05, 0.06, 0.3, new THREE.MeshStandardMaterial({
      color: bottleColors[i % bottleColors.length], roughness: 0.25, metalness: 0.2,
    }), 10);
    b.position.set(barX0 + 0.5 + (i % 11) * 0.62, (i % 2 ? 1.98 : 2.58), -5.72);
    scene.add(b);
  }

  // glowing beer coolers along the bar wall
  [[0x1f7a3d, 1.6], [0xd8e6ea, 3.4], [0x1f7a3d, 5.2], [0xd8e6ea, 6.9]].forEach(([c, x]) => {
    add(box(1.35, 2.0, 0.7, M.black), x, 1.0, -5.65);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.8), glow(c, 0.5));
    door.position.set(x, 1.05, -5.28);
    scene.add(door);
  });

  // neon signs above the back bar
  const sign1 = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.75), glow(PALETTE.amber, 0.7));
  sign1.position.set(2.6, 3.5, -5.9);
  scene.add(sign1);
  const sign2 = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.5), glow(0xff7a1a, 0.65));
  sign2.position.set(6.4, 3.5, -5.9);
  scene.add(sign2);
  const barNeon = new THREE.Mesh(
    new THREE.PlaneGeometry(2.0, 2.0 * neonAspect),
    new THREE.MeshBasicMaterial({ map: wordmarkTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  barNeon.position.set(4.6, 3.6, -5.88);
  scene.add(barNeon);

  // ---- the counter itself: L-shaped, front row of stools ----
  const counterFront = new THREE.MeshStandardMaterial({ color: 0x1e2a22, roughness: 0.7 });
  const run = add(box(6.6, 1.12, 1.0, counterFront), 4.5, 0.56, -4.2);      // main run
  run.castShadow = true;
  add(box(1.0, 1.12, 1.7, counterFront), 1.5, 0.56, -3.0);                  // return stub
  add(box(6.8, 0.1, 1.2, M.woodDark), 4.5, 1.13, -4.2);                     // tops
  add(box(1.2, 0.1, 1.8, M.woodDark), 1.5, 1.13, -3.0);
  add(box(0.9, 0.06, 0.05, glow(PALETTE.green, 0.45)), 4.5, 1.04, -3.66);   // green under-glow
  add(box(0.05, 0.06, 1.6, glow(PALETTE.green, 0.45)), 1.02, 1.04, -3.0);
  const footRail = cyl(0.04, 0.04, 6.4, M.chrome, 12);
  footRail.rotation.z = Math.PI / 2;
  footRail.position.set(4.5, 0.3, -3.55);
  scene.add(footRail);

  // bar tools
  const tap = cyl(0.06, 0.08, 0.45, M.chrome, 12);
  tap.position.set(4.2, 1.4, -4.3);
  scene.add(tap);
  const tapArm = cyl(0.03, 0.03, 0.3, M.chrome, 10);
  tapArm.rotation.x = Math.PI / 2.6;
  tapArm.position.set(4.2, 1.6, -4.2);
  scene.add(tapArm);
  const glass = cyl(0.09, 0.07, 0.22, new THREE.MeshStandardMaterial({ color: 0xf6f2e6, roughness: 0.15, transparent: true, opacity: 0.55 }), 14);
  glass.position.set(5.6, 1.28, -4.1);
  scene.add(glass);

  // ---- seating primitives ----
  function barStool(x, z) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const seat = cyl(0.21, 0.2, 0.09, M.leather, 20); seat.position.y = 0.8; g.add(seat);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const leg = cyl(0.022, 0.022, 0.8, M.chrome, 8);
      leg.position.set(Math.cos(a) * 0.16, 0.4, Math.sin(a) * 0.16);
      g.add(leg);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.02, 8, 20), M.chrome);
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.26; g.add(ring);
    const ring2 = ring.clone(); ring2.position.y = 0.6; ring2.geometry = new THREE.TorusGeometry(0.17, 0.018, 8, 20); g.add(ring2);
    scene.add(g);
    return g;
  }
  // the plan's row of six along the counter + one at the stub corner
  [2.6, 3.6, 4.6, 5.6, 6.6, 7.4].forEach((x) => barStool(x, -3.3));
  barStool(0.85, -2.2);

  function ottoman(x, z) {
    const o = cyl(0.29, 0.31, 0.46, M.ottoman, 18);
    o.position.set(x, 0.23, z);
    o.rotation.y = Math.random();
    o.castShadow = true;
    scene.add(o);
    return o;
  }

  // ---- COUCH on the front wall ----
  const couch = new THREE.Group();
  couch.position.set(1.0, 0, 5.5);
  const cBase = box(7.0, 0.45, 1.15, M.woodDark); cBase.position.y = 0.22; couch.add(cBase);
  const cSeat = box(6.9, 0.22, 1.1, M.leather); cSeat.position.y = 0.55; couch.add(cSeat);
  const cBack = box(6.9, 0.75, 0.28, M.leather); cBack.position.set(0, 1.0, 0.42); couch.add(cBack);
  for (let i = 0; i < 5; i++) {
    const rib = box(1.25, 0.62, 0.06, M.leatherDeep);
    rib.position.set(-2.75 + i * 1.38, 1.0, 0.26);
    couch.add(rib);
  }
  [-3.6, 3.6].forEach((x) => { const arm = box(0.3, 0.62, 1.15, M.leather); arm.position.set(x, 0.85, 0); couch.add(arm); });
  couch.children.forEach((c) => { c.castShadow = true; });
  scene.add(couch);
  // low table in front of the couch
  add(box(1.6, 0.08, 0.8, M.wood), 1.0, 0.45, 4.2);
  [[0.4, 4.2], [1.6, 4.2]].forEach(([x, z]) => { const l = cyl(0.06, 0.06, 0.44, M.woodWarm, 10); l.position.set(x, 0.22, z); scene.add(l); });
  ottoman(-0.4, 4.6); ottoman(2.4, 4.6);

  // ---- ENTRANCE / W.C block (front-left) with the CHEERS mural ----
  const partX = -4.75;
  add(box(0.3, 2.6, 3.0, M.plank), partX, 1.3, 4.6);          // room-facing wall
  add(box(0.34, 1.1, 3.0, M.brick), partX, 3.2, 4.6);         // brick above
  add(box(0.44, 0.14, 3.1, M.goldTrim), partX, 2.65, 4.6);    // gold cap
  add(box(3.6, 2.6, 0.3, M.plank), -6.4, 1.3, 3.05);          // W.C wall with doors
  [[-7.2, 'W.C'], [-5.6, 'W.C']].forEach(([x]) => {
    const door = box(1.0, 2.1, 0.08, new THREE.MeshStandardMaterial({ color: 0x2a1a12, roughness: 0.7 }));
    door.position.set(x, 1.05, 3.24);
    scene.add(door);
    const knob = cyl(0.04, 0.04, 0.12, M.chrome, 8);
    knob.rotation.x = Math.PI / 2;
    knob.position.set(x + 0.35, 1.05, 3.16);
    scene.add(knob);
  });
  // plank seams on the room-facing side
  for (let i = 0; i < 5; i++) {
    const seam = box(0.02, 2.5, 0.05, new THREE.MeshStandardMaterial({ color: 0x3a2413, roughness: 1 }));
    seam.position.set(partX + 0.17, 1.3, 3.35 + i * 0.6);
    scene.add(seam);
  }
  // mural: two clinking beer mugs + ribbon banner
  const mugMat = new THREE.MeshStandardMaterial({ color: 0xe8c46a, roughness: 0.5, emissive: 0x3a2400, emissiveIntensity: 0.5 });
  const foamMat = new THREE.MeshStandardMaterial({ color: 0xfff6e2, roughness: 0.8, emissive: 0x2a2418, emissiveIntensity: 0.4 });
  [[-0.55, -0.22], [0.55, 0.22]].forEach(([dz, rot]) => {
    const mug = cyl(0.3, 0.25, 0.8, mugMat, 18);
    mug.position.set(partX + 0.19, 1.85, 4.6 + dz);
    mug.rotation.x = rot;
    scene.add(mug);
    const splash = new THREE.Mesh(new THREE.SphereGeometry(0.26, 14, 12), foamMat);
    splash.position.set(partX + 0.19, 2.32, 4.6 + dz);
    splash.scale.set(1.1, 0.7, 1.1);
    scene.add(splash);
  });
  add(box(0.06, 0.42, 1.9, new THREE.MeshStandardMaterial({ color: PALETTE.cream, roughness: 0.8 })), partX + 0.19, 1.25, 4.6);
  const cheers = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.42), glow(0xff5a2a, 0.85));
  cheers.rotation.y = Math.PI / 2;
  cheers.position.set(partX + 0.22, 3.35, 4.6);
  scene.add(cheers);
  const exitLamp = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.24), glow(0xff4a2a, 0.9));
  exitLamp.rotation.y = Math.PI / 2;
  exitLamp.position.set(partX + 0.22, 2.15, 3.35);
  scene.add(exitLamp);
  // red banquette in front of the mural wall
  add(box(1.05, 0.5, 2.2, M.leather), partX + 0.9, 0.25, 4.7);
  add(box(0.2, 1.2, 2.2, M.leather), partX + 0.35, 1.05, 4.7);

  // office partition in the back-left corner
  add(box(0.25, 2.6, 1.9, M.wall), -5.7, 1.3, -5.1);
  add(box(2.3, 2.6, 0.25, M.wall), -6.85, 1.3, -4.2);

  // ---- WALL DECOR: crew posters, TV, open-mic banner ----
  const posterTex = new THREE.TextureLoader();
  function poster(file, w, h, x, y, z) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = -Math.PI / 2;
    const card = box(0.06, h + 0.16, w + 0.16, M.black);
    g.add(card);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ transparent: true }));
    face.position.x = -0.05;
    posterTex.load(`/assets/crew/${file}`, (tex) => { tex.colorSpace = THREE.SRGBColorSpace; face.material.map = tex; face.material.needsUpdate = true; });
    g.add(face);
    scene.add(g);
    return g;
  }
  poster('eliana-06.webp', 0.9, 1.25, ROOM.halfW - 0.12, 2.5, -1.6);
  poster('elpirata-07.webp', 0.9, 1.25, ROOM.halfW - 0.12, 2.5, 0.6);
  poster('eliana-02.webp', 0.85, 1.2, ROOM.halfW - 0.12, 2.5, 2.6);

  // TV on the right wall near the couch (the plan's corner label)
  const tvFrame = box(0.1, 1.0, 1.65, M.black);
  tvFrame.position.set(ROOM.halfW - 0.14, 2.6, 4.6);
  scene.add(tvFrame);
  const tv = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.88), glow(0xbfd8ff, 0.55));
  tv.rotation.y = -Math.PI / 2;
  tv.position.set(ROOM.halfW - 0.22, 2.6, 4.6);
  scene.add(tv);

  // open-mic banner on the back wall, left of the bar
  const omMat = new THREE.MeshBasicMaterial({ transparent: true });
  posterTex.load('/assets/openmic-night.webp?v=3', (tex) => { tex.colorSpace = THREE.SRGBColorSpace; omMat.map = tex; omMat.needsUpdate = true; });
  const om = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.8 * (439 / 1200)), omMat);
  om.position.set(-2.6, 3.0, -5.9);
  scene.add(om);

  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), glow(0xfff2d0, 0.8));
  lamp.position.set(ROOM.halfW - 0.3, 2.2, -2.4);
  scene.add(lamp);

  // ---- CLICKABLE TABLES (X-leg trestles + number tents) ----
  const tables = await loadTables();
  const tableGroups = [];
  const clickTargets = [];

  function tentTexture(label) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 192;
    const g = c.getContext('2d');
    g.fillStyle = '#f7f3e8'; g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = '#c9be9f'; g.lineWidth = 10; g.strokeRect(5, 5, c.width - 10, c.height - 10);
    g.fillStyle = '#141416';
    g.font = '700 120px "Helvetica Neue", Helvetica, Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(label, c.width / 2, c.height / 2 + 6);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  tables.slice(0, TABLE_SPOTS.length).forEach((t, i) => {
    const [x, z] = TABLE_SPOTS[i];
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    // A table already apartada for tonight keeps a steady gold glow so the
    // room reads at a glance which ones are still bookable.
    const reserved = Number(t.reservedTonight) > 0;
    const topMat = new THREE.MeshStandardMaterial({ color: PALETTE.wood, roughness: 0.45 });
    if (reserved) { topMat.emissive = new THREE.Color(0x6b5200); topMat.emissiveIntensity = 0.9; }
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 1.0), topMat);
    top.position.y = 0.95;
    top.castShadow = true;
    g.add(top);

    // X trestle legs
    const legMat = new THREE.MeshStandardMaterial({ color: PALETTE.woodWarm, roughness: 0.6 });
    [-0.36, 0.36].forEach((lz) => {
      [0.34, -0.34].forEach((rot) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.0, 0.1), legMat);
        leg.position.set(0, 0.45, lz);
        leg.rotation.x = rot;
        g.add(leg);
      });
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.9), legMat);
      brace.position.set(0, 0.28, lz);
      g.add(brace);
    });
    const stretcher = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.8), legMat);
    stretcher.rotation.x = Math.PI / 2;
    stretcher.position.set(0, 0.26, 0);
    g.add(stretcher);

    // ottomans on both ends, alternating sides
    const flip = i % 2 === 0 ? 1 : -1;
    [-1.0 * flip, 1.0 * flip].forEach((sx) => {
      const st = cyl(0.29, 0.31, 0.46, M.ottoman, 18);
      st.position.set(sx, 0.23, 0.15);
      st.castShadow = true;
      g.add(st);
    });

    // number tent (double sided so it reads from both sides)
    const num = (String(t.label || '').match(/\d+/) || [String(i + 1)])[0];
    const tentMat = new THREE.MeshStandardMaterial({ map: tentTexture(num), roughness: 0.8, side: THREE.DoubleSide });
    const tent = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.26), tentMat);
    tent.position.set(0.28, 1.13, -0.18);
    tent.rotation.y = 0.25;
    g.add(tent);
    const tentFoot = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.02, 0.16), M.black);
    tentFoot.position.set(0.28, 1.01, -0.18);
    g.add(tentFoot);

    // sanitiser bottle + ashtray (seen on every real table)
    const san = cyl(0.055, 0.06, 0.2, new THREE.MeshStandardMaterial({
      color: 0x9fd8e8, roughness: 0.2, transparent: true, opacity: 0.7,
    }), 12);
    san.position.set(-0.45, 1.1, 0.18);
    g.add(san);
    const pump = cyl(0.018, 0.018, 0.07, M.black, 8);
    pump.position.set(-0.45, 1.23, 0.18);
    g.add(pump);
    const ash = box(0.16, 0.05, 0.11, new THREE.MeshStandardMaterial({ color: 0x6a2bd6, roughness: 0.4 }));
    ash.position.set(-0.1, 1.02, 0.28);
    g.add(ash);

    g.userData = { table: t, topMat, tent, reserved };
    top.userData.group = g;
    tent.userData.group = g;
    tableGroups.push(g);
    clickTargets.push(top, tent);
    scene.add(g);
  });

  // After a booking lands, re-read the room so the just-apartada table turns
  // gold without a reload.
  async function refreshReserved() {
    const fresh = await loadTables();
    const byId = new Map(fresh.map((t) => [t.id, t]));
    tableGroups.forEach((g) => {
      const t = byId.get(g.userData.table.id);
      if (!t) return;
      g.userData.table = t;
      g.userData.reserved = Number(t.reservedTonight) > 0;
      if (hovered === g) return; // the hover repaint wins for the one under the cursor
      g.userData.topMat.emissive?.setHex(g.userData.reserved ? 0x6b5200 : 0x000000);
      g.userData.topMat.emissiveIntensity = g.userData.reserved ? 0.9 : 0;
    });
  }
  onTablesChanged = refreshReserved;

  // ---- pointer interaction (orbit + tap-to-reserve) ----
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let down = null, moved = 0, hovered = null, lastInput = 0;
  const el = renderer.domElement;

  function setPointer(e) {
    const r = el.getBoundingClientRect();
    pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  }
  function pick() {
    ray.setFromCamera(pointer, camera);
    const hit = ray.intersectObjects(clickTargets, false)[0];
    return hit ? hit.object.userData.group : null;
  }
  function highlight(g) {
    if (hovered === g) return;
    if (hovered) {
      hovered.userData.topMat.emissive?.setHex(hovered.userData.reserved ? 0x6b5200 : 0x000000);
      hovered.userData.topMat.emissiveIntensity = hovered.userData.reserved ? 0.9 : 0;
    }
    hovered = g;
    if (hovered) {
      hovered.userData.topMat.emissive?.setHex(0x8a6a00);
      hovered.userData.topMat.emissiveIntensity = 1;
    }
    el.style.cursor = hovered ? 'pointer' : 'grab';
  }

  el.style.cursor = 'grab';
  el.style.touchAction = 'none';
  el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; moved = 0; lastInput = performance.now(); el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', (e) => {
    if (down) {
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      moved += Math.abs(dx) + Math.abs(dy);
      orbit.theta -= dx * 0.005;
      orbit.phi -= dy * 0.004;
      down = { x: e.clientX, y: e.clientY };
      lastInput = performance.now();
      applyCamera();
    } else {
      setPointer(e);
      highlight(pick());
    }
  });
  el.addEventListener('pointerup', (e) => {
    const wasClick = down && moved < 8;
    down = null;
    lastInput = performance.now();
    if (wasClick) {
      setPointer(e);
      const g = pick();
      if (g) openReservation(g.userData.table);
    }
  });
  el.addEventListener('wheel', (e) => { e.preventDefault(); orbit.radius += e.deltaY * 0.01; lastInput = performance.now(); applyCamera(); }, { passive: false });

  // pinch zoom
  let pinchDist = 0;
  el.addEventListener('touchmove', (e) => {
    if (e.touches.length === 2) {
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      if (pinchDist) { orbit.radius += (pinchDist - d) * 0.02; applyCamera(); }
      pinchDist = d;
      lastInput = performance.now();
    }
  }, { passive: true });
  el.addEventListener('touchend', () => { pinchDist = 0; });

  // ---- resize + render loop ----
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;               // hidden / not laid out yet — keep last size
    renderer.setSize(w, h);
    camera.aspect = w / h;
    // portrait phones see the room sideways otherwise: open the lens up
    camera.fov = THREE.MathUtils.clamp(55 / Math.max(camera.aspect, 0.62), 55, 78);
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  // the section can be laid out after boot (mobile webviews, lazy reveals), so
  // follow the container itself too.
  if (window.ResizeObserver) new ResizeObserver(resize).observe(container);
  resize();

  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const t = clock.getElapsedTime();
    // stage rig breathes, neon flickers
    stageSpot.intensity = 140 + Math.sin(t * 2.2) * 32;
    stageGlowLight.intensity = 40 + Math.sin(t * 1.4 + 1) * 10;
    neon.material.opacity = 0.85 + Math.sin(t * 3.1) * 0.15;
    cheers.material.opacity = 0.75 + Math.sin(t * 4.3) * 0.12;
    if (!down && performance.now() - lastInput > 6000) {
      orbit.theta += 0.0007;
      applyCamera();
    }
    renderer.render(scene, camera);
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

// Interactive 3D recreation of Moe Taberna for the landing page.
// Built on the vendored three.js module (./vendor/three.module.min.js) and
// modelled on the walkthrough video of the real bar (moe3d.mov):
//   · far end  → low stage, magenta-lit drum kit, yellow "Moe" neon, PAR truss
//   · right    → long bar counter with green under-glow, chrome stools with red
//                cushions, back bar with glowing beer coolers and neon signs
//   · left     → entrance partition (wood mural + brick + "CHEERS!" neon),
//                red tufted banquette, then a run of red high-back booths
//   · floor    → light tile grid of wooden X-leg trestle tables, each with a
//                number tent, sanitiser bottle and black leather ottomans
//   · ceiling  → black, white ceiling fans, light panels, stage truss
// Every table is a raycast target — tapping one opens the table-reservation
// form, which posts to the API.
//
// Controls: drag to orbit, wheel / pinch to zoom. No external control module;
// a compact spherical-orbit implementation lives below.

import * as THREE from './vendor/three.module.min.js';

const VENUE_SLUG = 'moetaberna';
const API_BASE = '/api';

// Fallback layout used when the API can't be reached (offline preview / dev),
// so the scene and its click targets always work.
const FALLBACK_TABLES = [
  { id: 'local-1', label: 'Mesa 1' }, { id: 'local-2', label: 'Mesa 2' },
  { id: 'local-3', label: 'Mesa 3' }, { id: 'local-4', label: 'Mesa 4' },
  { id: 'local-5', label: 'Mesa 5' }, { id: 'local-6', label: 'Mesa 6' },
  { id: 'local-7', label: 'Mesa 7' }, { id: 'local-8', label: 'Mesa 8' },
  { id: 'local-9', label: 'Mesa 9' }, { id: 'local-10', label: 'Mesa 10' },
  { id: 'local-11', label: 'Barra 1' }, { id: 'local-12', label: 'Barra 2' },
];

const PALETTE = {
  bg: 0x0a0a0c,
  wall: 0x1b1a1c,
  brick: 0x55291f,
  brickDark: 0x3d1d17,
  wood: 0x8a5c2e,        // table tops
  woodWarm: 0x9c6a34,    // trestle legs
  woodDark: 0x4a3220,    // bar top / wainscot
  plank: 0x6e4a28,       // entrance partition panelling
  tile: 0xbdbab2,
  tileLine: 0x8d8a83,
  black: 0x101012,
  chrome: 0xc9ccd2,
  red: 0xa32233,         // leather banquettes / stool cushions
  redDeep: 0x7d1a28,
  gold: 0xffd60a,        // Moe neon
  amber: 0xffb43c,
  magenta: 0xff2e7e,
  violet: 0x9a3cff,
  green: 0x2bd66b,       // bar under-glow / coolers
  blue: 0x3e8bff,
  cream: 0xf3e6c8,
};

// Room footprint (metres-ish). Depth runs from the entrance (z = +9) to the
// stage wall (z = -7.5).
const ROOM = { halfW: 7.5, zFront: 9.2, zBack: -7.8, height: 4.25 };

// Twelve floor positions following the real arrangement: three columns
// (left / centre / right) staggered from the stage down to the entrance.
const TABLE_SPOTS = [
  [-4.2, 0.8], [-0.6, 0.8], [2.6, 0.8],
  [-4.2, 2.8], [-0.6, 2.8], [2.6, 2.8],
  [-4.2, 4.8], [-0.6, 4.8], [2.6, 4.8],
  [-4.2, 6.8], [-0.6, 6.8], [2.6, 6.8],
];

export async function initBarScene(container) {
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
  scene.fog = new THREE.Fog(PALETTE.bg, 16, 40);

  const camera = new THREE.PerspectiveCamera(55, container.clientWidth / container.clientHeight, 0.1, 120);

  // ---- spherical orbit camera ----
  // The camera is kept *inside* the room (below the ceiling, away from the
  // walls) so orbiting never shows the black void outside the shell.
  const target = new THREE.Vector3(0.1, 1.25, -1.4);
  const orbit = { theta: -0.12, phi: 1.30, radius: 10.5 };
  const LIMITS = { phiMin: 0.55, phiMax: 1.45, rMin: 4.5, rMax: 15 };
  const INSIDE = { x: ROOM.halfW - 0.7, zFront: ROOM.zFront - 0.7, zBack: ROOM.zBack + 0.7, yMin: 1.0, yMax: ROOM.height - 0.35 };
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

  // ---- shared materials ----
  const M = {
    wall: new THREE.MeshStandardMaterial({ color: PALETTE.wall, roughness: 0.95 }),
    brick: new THREE.MeshStandardMaterial({ color: PALETTE.brick, roughness: 0.95 }),
    brickDark: new THREE.MeshStandardMaterial({ color: PALETTE.brickDark, roughness: 0.95 }),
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
  const emissive = (hex, intensity = 1.4) => new THREE.MeshStandardMaterial({
    color: 0x0e0e10, emissive: hex, emissiveIntensity: intensity, roughness: 0.6,
  });

  const box = (w, h, d, mat) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  const cyl = (rt, rb, h, mat, seg = 20) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  const place = (mesh, x, y, z) => { mesh.position.set(x, y, z); scene.add(mesh); return mesh; };

  // ---- lighting ----
  scene.add(new THREE.AmbientLight(0x50505a, 0.55));
  scene.add(new THREE.HemisphereLight(0x3a3a4a, 0x1a1208, 0.45));

  const key = new THREE.DirectionalLight(0xffe3b8, 0.55);
  key.position.set(-4, 8, 9);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -12; key.shadow.camera.right = 12;
  key.shadow.camera.top = 12; key.shadow.camera.bottom = -12;
  scene.add(key);

  // stage: magenta wash + a purple spot on the kit
  const stageSpot = new THREE.SpotLight(PALETTE.magenta, 140, 18, Math.PI / 5.5, 0.45, 1.6);
  stageSpot.position.set(0, 3.9, -3.4);
  stageSpot.target.position.set(0, 0.7, -6.2);
  scene.add(stageSpot, stageSpot.target);
  const stageGlowLight = new THREE.PointLight(PALETTE.violet, 45, 14, 2);
  stageGlowLight.position.set(0, 1.7, -5.9);
  scene.add(stageGlowLight);

  // bar: warm ceiling wash + green under-counter spill
  const barLight = new THREE.PointLight(PALETTE.amber, 55, 16, 2);
  barLight.position.set(5.4, 3.2, 3.4);
  scene.add(barLight);
  const barGreen = new THREE.PointLight(PALETTE.green, 22, 9, 2);
  barGreen.position.set(4.7, 0.55, 4.2);
  scene.add(barGreen);

  // entrance: amber glow off the "CHEERS!" neon
  const entranceLight = new THREE.PointLight(0xff8a3c, 30, 13, 2);
  entranceLight.position.set(-5.2, 2.9, 6.4);
  scene.add(entranceLight);

  // ---- floor: light tile with a grout grid ----
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.halfW * 2, ROOM.zFront - ROOM.zBack), M.tile);
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = (ROOM.zFront + ROOM.zBack) / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const groutMat = new THREE.MeshStandardMaterial({ color: PALETTE.tileLine, roughness: 0.8 });
  const depth = ROOM.zFront - ROOM.zBack;
  for (let i = 0; i <= 14; i++) {
    const strip = box(0.05, 0.012, depth, groutMat);
    strip.position.set(-ROOM.halfW + (i * ROOM.halfW * 2) / 14, 0.006, (ROOM.zFront + ROOM.zBack) / 2);
    scene.add(strip);
  }
  for (let i = 0; i <= 19; i++) {
    const strip = box(ROOM.halfW * 2, 0.012, 0.05, groutMat);
    strip.position.set(0, 0.006, ROOM.zBack + (i * depth) / 19);
    scene.add(strip);
  }

  // ---- shell: walls, ceiling, wainscot ----
  place(box(ROOM.halfW * 2, ROOM.height, 0.4, M.wall), 0, ROOM.height / 2, ROOM.zBack);
  const leftWall = place(box(0.4, ROOM.height, depth, M.wall), -ROOM.halfW - 0.2, ROOM.height / 2, (ROOM.zFront + ROOM.zBack) / 2);
  place(box(0.4, ROOM.height, depth, M.wall), ROOM.halfW + 0.2, ROOM.height / 2, (ROOM.zFront + ROOM.zBack) / 2);
  leftWall.visible = true;

  // front (entrance) wall with a doorway, plus the brick pier seen at the door
  place(box(4.2, ROOM.height, 0.4, M.wall), -5.4, ROOM.height / 2, ROOM.zFront);
  place(box(7.8, ROOM.height, 0.4, M.wall), 3.6, ROOM.height / 2, ROOM.zFront);
  place(box(3.0, 1.1, 0.4, M.wall), -1.5, ROOM.height - 0.55, ROOM.zFront);
  const brickCol = place(box(1.4, ROOM.height, 0.35, M.brick), -6.8, ROOM.height / 2, ROOM.zFront - 0.45);
  for (let i = 0; i < 9; i++) {
    const course = box(1.4, 0.06, 0.06, new THREE.MeshStandardMaterial({ color: 0x2a1410, roughness: 1 }));
    course.position.set(-6.8, 0.35 + i * 0.44, ROOM.zFront - 0.65);
    scene.add(course);
  }

  // dark wood wainscot along the right wall (behind the booths)
  const wainscot = place(box(0.12, 1.15, 10, M.woodDark), ROOM.halfW - 0.06, 0.58, 1.2);
  wainscot.material = M.woodDark;

  // ceiling + beams
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.halfW * 2, depth), new THREE.MeshStandardMaterial({ color: 0x0f0f11, roughness: 1 }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, ROOM.height, (ROOM.zFront + ROOM.zBack) / 2);
  scene.add(ceiling);
  for (let i = 0; i < 4; i++) {
    place(box(ROOM.halfW * 2, 0.16, 0.16, M.black), 0, ROOM.height - 0.1, ROOM.zBack + 2 + i * 3.6);
  }
  // recessed light panels
  const panelMat = glow(0xfff0cf, 0.3);
  [[-2.6, 1.4], [3.2, 2.6], [-1.4, 5.6], [3.4, 6.6]].forEach(([x, z]) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55), panelMat);
    p.rotation.x = Math.PI / 2;
    p.position.set(x, ROOM.height - 0.06, z);
    scene.add(p);
  });

  // ceiling fans (blades spin in the render loop)
  const fans = [];
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0xd6d3cd, roughness: 0.75 });
  [[-3.2, -1.0], [3.0, 2.0], [-2.8, 5.0]].forEach(([x, z]) => {
    const g = new THREE.Group();
    g.position.set(x, ROOM.height - 0.04, z);
    const rod = cyl(0.04, 0.04, 0.4, M.chrome, 10); rod.position.y = -0.2; g.add(rod);
    const motor = cyl(0.14, 0.12, 0.12, M.chrome, 16); motor.position.y = -0.44; g.add(motor);
    const hub = cyl(0.06, 0.06, 0.05, M.chrome, 12); hub.position.y = -0.52; g.add(hub);
    const blades = new THREE.Group();
    blades.position.y = -0.5;
    for (let i = 0; i < 4; i++) {
      const b = box(0.86, 0.025, 0.17, bladeMat);
      b.position.x = 0.55;
      const arm = new THREE.Group();
      arm.rotation.y = (i * Math.PI) / 2;
      arm.add(b);
      blades.add(arm);
    }
    g.add(blades);
    fans.push(blades);
    scene.add(g);
  });

  // ---- STAGE (far end) ----
  const stage = place(box(6.4, 0.4, 3.4, new THREE.MeshStandardMaterial({ color: 0x1d1712, roughness: 0.8 })), 0, 0.2, -6.0);
  stage.receiveShadow = true;
  // magenta lip light along the stage edge
  const stageLip = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.1, 0.06), glow(PALETTE.magenta, 0.85));
  place(stageLip, 0, 0.42, -4.32);

  // yellow "Moe" neon above the kit (additive wordmark: dark bg drops out)
  const wordmarkTex = await new Promise((resolve) => {
    new THREE.TextureLoader().load('/assets/wordmark.webp?v=3', (tex) => { tex.colorSpace = THREE.SRGBColorSpace; resolve(tex); }, undefined, () => resolve(null));
  });
  const neonMat = new THREE.MeshBasicMaterial({ map: wordmarkTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const neonAspect = 970 / 1600;
  const neon = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6 * neonAspect), neonMat);
  neon.position.set(0, 3.0, ROOM.zBack + 0.28);
  scene.add(neon);
  // drum kit
  const shellMat = new THREE.MeshStandardMaterial({ color: 0x6d1233, roughness: 0.35, metalness: 0.35, emissive: 0x4a0c34, emissiveIntensity: 1.1 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd9b44a, roughness: 0.32, metalness: 0.85 });
  const stick = new THREE.MeshStandardMaterial({ color: 0x1a1a1d, roughness: 0.6, metalness: 0.4 });
  const standOf = (x, y, z, h) => { const s = cyl(0.028, 0.045, h, stick, 8); s.position.set(x, y, z); scene.add(s); return s; };

  const kick = cyl(0.56, 0.56, 0.52, shellMat, 28);
  kick.rotation.x = Math.PI / 2;
  kick.position.set(0, 0.98, -5.5);
  kick.castShadow = true;
  scene.add(kick);
  const kickHead = new THREE.Mesh(new THREE.CircleGeometry(0.53, 28), new THREE.MeshStandardMaterial({
    color: 0xf1e6d8, roughness: 0.7, emissive: 0x5a1a44, emissiveIntensity: 0.7,
  }));
  kickHead.position.set(0, 0.98, -5.23);
  scene.add(kickHead);

  const tomGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.34, 22);
  [[-0.44, 1.55, -5.62], [0.44, 1.55, -5.62]].forEach(([x, y, z]) => {
    const tom = new THREE.Mesh(tomGeo, shellMat);
    tom.position.set(x, y, z);
    tom.rotation.x = -0.22;
    tom.rotation.z = x < 0 ? 0.12 : -0.12;
    scene.add(tom);
  });
  const floorTom = cyl(0.32, 0.32, 0.44, shellMat, 22);
  floorTom.position.set(1.15, 0.92, -5.15);
  scene.add(floorTom);
  const snare = cyl(0.24, 0.24, 0.22, new THREE.MeshStandardMaterial({ color: 0xb9bec6, roughness: 0.3, metalness: 0.8 }), 22);
  snare.position.set(-0.95, 0.92, -5.05);
  scene.add(snare);
  const throne = cyl(0.24, 0.22, 0.14, M.ottoman, 18);
  throne.position.set(0, 0.62, -4.7);
  scene.add(throne);
  standOf(0, 0.31, -4.7, 0.62);

  const cymGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.025, 26);
  [[-1.45, 1.72, -5.5, 1.0], [1.5, 1.62, -5.7, 0.85]].forEach(([x, y, z, h]) => {
    const c = new THREE.Mesh(cymGeo, brass);
    c.position.set(x, y, z);
    c.rotation.z = x < 0 ? 0.16 : -0.16;
    scene.add(c);
    standOf(x, 0.4 + h / 2 + 0.2, z, h + 0.4);
  });
  // hi-hat pair
  [-1.05, -0.98].forEach((y, i) => {
    const hh = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.02, 22), brass);
    hh.position.set(-1.5, y, -4.95);
    hh.rotation.z = 0.08;
    scene.add(hh);
    if (i === 0) standOf(-1.5, 0.65, -4.95, 1.3);
  });

  // mic stand at the front of the stage
  standOf(0.1, 0.9, -4.55, 1.4);
  const mic = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 10), stick);
  mic.position.set(0.1, 1.62, -4.5);
  scene.add(mic);

  // PA stacks + amp rack
  const paMat = new THREE.MeshStandardMaterial({ color: 0x121214, roughness: 0.9 });
  [[-3.5, -6.4], [-3.5, -5.4]].forEach(([x, z]) => { const s = box(0.8, 1.1, 0.6, paMat); s.position.set(x, 0.95, z); scene.add(s); });
  place(box(0.8, 0.5, 0.6, paMat), -3.5, 1.75, -5.9);
  const amp = place(box(0.9, 0.6, 0.5, paMat), 3.3, 0.7, -6.3);
  amp.castShadow = true;

  // lighting truss over the stage with coloured PAR cans
  const trussMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.6, metalness: 0.6 });
  const truss = new THREE.Group();
  truss.position.set(0, 3.65, -3.9);
  truss.add(box(6.8, 0.1, 0.1, trussMat));
  const trussBack = box(6.8, 0.1, 0.1, trussMat); trussBack.position.z = -0.7; truss.add(trussBack);
  [-3.35, 3.35].forEach((x) => {
    const upright = box(0.1, 0.1, 0.8, trussMat);
    upright.position.set(x, 0, -0.35);
    upright.rotation.x = Math.PI / 2;
    truss.add(upright);
    const diag = box(0.06, 0.06, 0.9, trussMat);
    diag.position.set(x, 0, -0.35);
    diag.rotation.x = Math.PI / 2 - 0.5;
    truss.add(diag);
  });
  const parColors = [PALETTE.magenta, PALETTE.blue, PALETTE.amber, PALETTE.green, PALETTE.violet, PALETTE.magenta];
  parColors.forEach((c, i) => {
    const x = -2.8 + i * 1.12;
    const body = cyl(0.12, 0.14, 0.28, trussMat, 12);
    body.position.set(x, -0.2, -0.35);
    body.rotation.x = 0.5;
    truss.add(body);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.11, 16), glow(c, 0.95));
    lens.position.set(x, -0.31, -0.27);
    lens.rotation.x = Math.PI - 0.5;
    truss.add(lens);
  });
  scene.add(truss);

  // ---- BAR (right side) ----
  const barFront = place(box(0.95, 1.12, 6.6, new THREE.MeshStandardMaterial({ color: 0x1e2a22, roughness: 0.7 })), 5.5, 0.56, 4.2);
  barFront.castShadow = true;
  const barTop = place(box(1.25, 0.1, 6.8, M.woodDark), 5.45, 1.13, 4.2);
  // green LED under the lip
  const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, 6.6), glow(PALETTE.green, 0.45));
  place(ledStrip, 5.42, 1.04, 4.2);
  // chrome foot rail
  const footRail = cyl(0.04, 0.04, 6.6, M.chrome, 12);
  footRail.rotation.x = Math.PI / 2;
  footRail.position.set(4.92, 0.28, 4.2);
  scene.add(footRail);

  // back bar: counter, shelves, glowing coolers, neon
  place(box(1.0, 0.9, 6.4, M.woodDark), 6.9, 0.45, 4.2);
  place(box(1.05, 0.08, 6.4, M.woodWarm), 6.9, 0.92, 4.2);
  const shelf1 = place(box(0.5, 0.06, 5.4, M.woodWarm), 7.15, 1.75, 4.2);
  const shelf2 = place(box(0.5, 0.06, 5.4, M.woodWarm), 7.15, 2.35, 4.2);
  // bottles on the shelves
  const bottleColors = [0x2f7d3a, 0x7a3b12, 0x1f4f8c, 0x8c1f2f, 0xb98a2a];
  for (let i = 0; i < 26; i++) {
    const b = cyl(0.05, 0.06, 0.3, new THREE.MeshStandardMaterial({
      color: bottleColors[i % bottleColors.length], roughness: 0.25, metalness: 0.2,
    }), 10);
    b.position.set(7.12, (i % 2 ? 1.93 : 2.53), 1.8 + Math.floor(i / 2) * 0.42);
    scene.add(b);
  }
  // beer coolers (glowing fronts)
  [[0x1f7a3d, 1.6], [0xd8e6ea, 3.3], [0x1f7a3d, 5.0], [0xd8e6ea, 6.6]].forEach(([c, z]) => {
    const fridge = place(box(0.9, 2.0, 1.15, M.black), 6.95, 1.0, z);
    fridge.castShadow = false;
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 1.85), glow(c, 0.55));
    door.rotation.y = -Math.PI / 2;
    door.position.set(6.48, 1.05, z);
    scene.add(door);
  });
  // "BEER IS THE ANSWER" style neon + small "YES" sign on the back wall
  const neonSign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.75), glow(PALETTE.amber, 0.75));
  neonSign.rotation.y = -Math.PI / 2;
  neonSign.position.set(7.28, 2.95, 2.4);
  scene.add(neonSign);
  const neonSign2 = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.42), glow(0xff7a1a, 0.7));
  neonSign2.rotation.y = -Math.PI / 2;
  neonSign2.position.set(7.28, 2.9, 5.4);
  scene.add(neonSign2);
  // bar-side Moe neon (smaller, above the coolers)
  const barNeon = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 1.9 * neonAspect),
    new THREE.MeshBasicMaterial({ map: wordmarkTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  barNeon.rotation.y = -Math.PI / 2;
  barNeon.position.set(7.26, 3.55, 4.1);
  scene.add(barNeon);

  // bar tools on the counter
  const tap = cyl(0.06, 0.08, 0.45, M.chrome, 12);
  tap.position.set(5.5, 1.4, 3.1);
  scene.add(tap);
  const tapArm = cyl(0.03, 0.03, 0.3, M.chrome, 10);
  tapArm.rotation.z = Math.PI / 2.6;
  tapArm.position.set(5.42, 1.6, 3.1);
  scene.add(tapArm);
  const glass = cyl(0.09, 0.07, 0.22, new THREE.MeshStandardMaterial({ color: 0xf6f2e6, roughness: 0.15, transparent: true, opacity: 0.55 }), 14);
  glass.position.set(5.2, 1.28, 4.9);
  scene.add(glass);

  // ---- stools: chrome bar stools at the counter, leather ottomans at tables ----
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
  [-1.4, -0.2, 1.0, 2.2, 3.4, 4.6, 5.8].forEach((z) => barStool(4.42, z));

  function ottoman(x, z, ry = 0) {
    const o = cyl(0.29, 0.31, 0.46, M.ottoman, 18);
    o.position.set(x, 0.23, z);
    o.rotation.y = ry;
    o.castShadow = true;
    scene.add(o);
    return o;
  }

  // ---- RED BOOTHS (right wall, front half) ----
  function booth(z) {
    const g = new THREE.Group();
    g.position.set(6.55, 0, z);
    const base = box(1.7, 0.45, 1.5, M.woodDark); base.position.set(0, 0.23, 0); g.add(base);
    const seat = box(1.6, 0.16, 1.42, M.leather); seat.position.set(0, 0.53, 0); g.add(seat);
    const back = box(0.22, 1.35, 1.45, M.leather); back.position.set(0.72, 1.2, 0); g.add(back);
    // tufting ribs
    for (let i = 0; i < 3; i++) {
      const rib = box(0.06, 1.2, 0.05, M.leatherDeep);
      rib.position.set(0.6, 1.2, -0.45 + i * 0.45);
      g.add(rib);
    }
    const wing = box(1.5, 1.15, 0.2, M.leather); wing.position.set(-0.05, 1.05, -0.78); g.add(wing);
    const wing2 = wing.clone(); wing2.position.z = 0.78; g.add(wing2);
    // table
    const top = box(1.3, 0.09, 1.15, M.wood); top.position.set(-1.35, 0.74, 0); top.castShadow = true; g.add(top);
    const legA = box(0.1, 0.72, 0.1, M.woodWarm); legA.position.set(-1.35, 0.36, -0.4); legA.rotation.z = 0.18; g.add(legA);
    const legB = legA.clone(); legB.position.z = 0.4; legB.rotation.z = -0.18; g.add(legB);
    scene.add(g);
    return g;
  }
  [-2.3, -0.6, 1.1].forEach(booth);

  // ---- ENTRANCE PARTITION (left) : wood mural + brick + CHEERS neon ----
  const partX = -5.7;
  place(box(0.35, 2.5, 5.6, M.plank), partX, 1.25, 6.1);
  place(box(0.4, 1.5, 5.6, M.brick), partX, 3.25, 6.1);
  place(box(0.52, 0.14, 5.7, M.goldTrim), partX, 2.55, 6.1);
  // plank seams on the room-facing side
  for (let i = 0; i < 9; i++) {
    const seam = box(0.02, 2.4, 0.05, new THREE.MeshStandardMaterial({ color: 0x3a2413, roughness: 1 }));
    seam.position.set(partX + 0.19, 1.25, 3.6 + i * 0.62);
    scene.add(seam);
  }
  // mural: two clinking beer mugs + ribbon banner
  const mugMat = new THREE.MeshStandardMaterial({ color: 0xe8c46a, roughness: 0.5, emissive: 0x3a2400, emissiveIntensity: 0.5 });
  const foamMat = new THREE.MeshStandardMaterial({ color: 0xfff6e2, roughness: 0.8, emissive: 0x2a2418, emissiveIntensity: 0.4 });
  [[-0.42, -0.2], [0.42, 0.2]].forEach(([dz, rot]) => {
    const mug = cyl(0.34, 0.28, 0.9, mugMat, 18);
    mug.position.set(partX + 0.2, 1.75, 6.1 + dz * 2.2);
    mug.rotation.x = rot;
    scene.add(mug);
    const splash = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 12), foamMat);
    splash.position.set(partX + 0.2, 2.28, 6.1 + dz * 2.2);
    splash.scale.set(1.1, 0.7, 1.1);
    scene.add(splash);
  });
  const banner = box(0.06, 0.5, 2.4, new THREE.MeshStandardMaterial({ color: PALETTE.cream, roughness: 0.8 }));
  banner.position.set(partX + 0.2, 1.1, 6.1);
  scene.add(banner);
  // "CHEERS!" neon above the partition
  const cheers = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.46), glow(0xff5a2a, 0.85));
  cheers.rotation.y = Math.PI / 2;
  cheers.position.set(partX + 0.23, 3.5, 6.1);
  scene.add(cheers);
  const cheersHalo = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.2), glow(0xff7a3c, 0.2));
  cheersHalo.rotation.y = Math.PI / 2;
  cheersHalo.position.set(partX + 0.22, 3.5, 6.1);
  scene.add(cheersHalo);
  // red tufted banquette in front of the partition
  const entranceBan = place(box(1.15, 0.5, 2.6, M.leather), partX + 1.0, 0.25, 5.4);
  entranceBan.castShadow = true;
  const entranceBack = place(box(0.22, 1.25, 2.6, M.leather), partX + 0.42, 1.05, 5.4);
  for (let i = 0; i < 4; i++) {
    const rib = box(0.05, 1.1, 0.05, M.leatherDeep);
    rib.position.set(partX + 0.3, 1.05, 4.4 + i * 0.66);
    scene.add(rib);
  }
  // warm "exit" lamp on the partition edge
  const exitLamp = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.26), glow(0xff4a2a, 0.9));
  exitLamp.rotation.y = Math.PI / 2;
  exitLamp.position.set(partX + 0.2, 2.15, 3.45);
  scene.add(exitLamp);

  // ---- WALL DECOR: crew posters + a glowing TV ----
  const posterTex = new THREE.TextureLoader();
  function poster(file, w, h, x, y, z, ry) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    const card = box(0.06, h + 0.16, w + 0.16, M.black);
    g.add(card);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ transparent: true }));
    face.rotation.y = -Math.PI / 2;
    face.position.x = -0.05;
    posterTex.load(`/assets/crew/${file}`, (tex) => { tex.colorSpace = THREE.SRGBColorSpace; face.material.map = tex; face.material.needsUpdate = true; });
    g.add(face);
    scene.add(g);
    return g;
  }
  poster('eliana-06.webp', 0.9, 1.25, ROOM.halfW - 0.12, 2.45, -0.9, Math.PI / 2);
  poster('elpirata-07.webp', 0.9, 1.25, ROOM.halfW - 0.12, 2.45, -2.9, Math.PI / 2);
  poster('eliana-02.webp', 0.85, 1.2, ROOM.halfW - 0.12, 2.5, 6.9, Math.PI / 2);
  // open-mic banner near the stage
  const omMat = new THREE.MeshBasicMaterial({ transparent: true });
  posterTex.load('/assets/openmic-night.webp?v=3', (tex) => { tex.colorSpace = THREE.SRGBColorSpace; omMat.map = tex; omMat.needsUpdate = true; });
  const om = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6 * (439 / 1200)), omMat);
  om.rotation.y = -Math.PI / 2;
  om.position.set(ROOM.halfW - 0.14, 2.9, -4.9);
  scene.add(om);
  // TV screen high on the right wall
  const tv = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.85), glow(0xbfd8ff, 0.6));
  tv.rotation.y = -Math.PI / 2;
  tv.position.set(ROOM.halfW - 0.14, 3.15, 0.6);
  scene.add(tv);
  const tvFrame = box(0.08, 0.95, 1.6, M.black);
  tvFrame.position.set(ROOM.halfW - 0.1, 3.15, 0.6);
  scene.add(tvFrame);
  // round wall lamp
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), glow(0xfff2d0, 0.8));
  lamp.position.set(ROOM.halfW - 0.25, 2.6, 4.9);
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

    const topMat = new THREE.MeshStandardMaterial({ color: PALETTE.wood, roughness: 0.45 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 1.0), topMat);
    top.position.y = 0.95;
    top.castShadow = true;
    g.add(top);

    // X trestle legs (two crossing pairs along the depth)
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

    // two leather ottomans per table, alternating ends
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

    // sanitiser bottle + purple ashtray (details seen on every real table)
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

    g.userData = { table: t, topMat, tent };
    top.userData.group = g;
    tent.userData.group = g;
    tableGroups.push(g);
    clickTargets.push(top, tent);
    scene.add(g);
  });

  // spare ottomans along the aisles, like the real floor
  [[-2.4, 1.8], [1.0, 1.8], [-2.4, 3.8], [1.0, 3.8], [-2.4, 5.8], [1.0, 5.8]].forEach(([x, z]) => ottoman(x, z, Math.random()));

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
    if (hovered) hovered.userData.topMat.emissive?.setHex(0x000000);
    hovered = g;
    if (hovered) {
      hovered.userData.topMat.emissive?.setHex(0x553f00);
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
    // stage rig breathes, neon flickers, fans spin
    stageSpot.intensity = 130 + Math.sin(t * 2.2) * 30;
    stageGlowLight.intensity = 40 + Math.sin(t * 1.4 + 1) * 10;
    neon.material.opacity = 0.85 + Math.sin(t * 3.1) * 0.15;
    cheers.material.opacity = 0.75 + Math.sin(t * 4.3) * 0.12;
    ledStrip.material.opacity = 0.65 + Math.sin(t * 1.8) * 0.2;
    fans.forEach((f, i) => { f.rotation.y += 0.02 + i * 0.004; });
    // idle: slow drift so the room feels alive on first load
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

// ---- reservation modal ----
function openReservation(table) {
  closeModal();
  const overlay = document.createElement('div');
  overlay.className = 'rsv-overlay';
  overlay.innerHTML = `
    <div class="rsv-card" role="dialog" aria-modal="true" aria-label="Reservar mesa">
      <button class="rsv-close" aria-label="Cerrar">✕</button>
      <div class="rsv-kicker">MOE TABERNA · RESERVA</div>
      <h3 class="rsv-title">${escapeHtml(table.label)}</h3>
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
    </div>`;
  document.body.appendChild(overlay);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });
  overlay.querySelector('.rsv-close').addEventListener('click', closeModal);

  overlay.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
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
      if (!r.ok) throw new Error('failed');
      msg.textContent = `¡Listo! ${table.label} apartada para ${body.name}. Nos vemos el ${body.slot}. 🤘`;
      msg.classList.add('ok');
    } catch {
      msg.textContent = 'No pudimos enviarla. Escanea el QR de tu mesa o intenta de nuevo.';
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
  if (c) initBarScene(c).catch((err) => { c.innerHTML = '<div class="bar3d-fallback">Tu navegador no pudo cargar el 3D del bar.</div>'; console.error(err); });
};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

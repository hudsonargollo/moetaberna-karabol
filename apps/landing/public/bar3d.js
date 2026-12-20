// Interactive 3D recreation of Moe Taberna for the landing page.
// Built on the vendored three.js module (./vendor/three.module.min.js) and
// modelled on the bar walkthrough video: brick walls, the golden "Moe" neon,
// a magenta-lit stage with a drum kit, a backlit bar, red banquettes and a
// floor of wooden X-leg tables. Every table is a raycast target — tapping one
// opens the table-reservation form, which posts to the API.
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
  { id: 'local-7', label: 'Barra 1' }, { id: 'local-8', label: 'Barra 2' },
];

const PALETTE = {
  bg: 0x0d0d0f,
  floor: 0x241a12,
  brick: 0x4a241d,
  brickDark: 0x3a1b16,
  wood: 0x6b4a2a,
  woodDark: 0x4c331d,
  metal: 0x141416,
  red: 0x8e1f2f,
  gold: 0xffd60a,
  magenta: 0xff2e7e,
  blue: 0x3e8bff,
  green: 0x2bd66b,
};

export async function initBarScene(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.bg);
  scene.fog = new THREE.Fog(PALETTE.bg, 18, 34);

  const camera = new THREE.PerspectiveCamera(55, container.clientWidth / container.clientHeight, 0.1, 100);

  // ---- spherical orbit camera ----
  const target = new THREE.Vector3(0, 1.3, -0.5);
  const orbit = { theta: 0.0, phi: 1.28, radius: 11.5 };
  const LIMITS = { phiMin: 0.35, phiMax: 1.45, rMin: 6, rMax: 20 };
  function applyCamera() {
    orbit.phi = Math.min(LIMITS.phiMax, Math.max(LIMITS.phiMin, orbit.phi));
    orbit.radius = Math.min(LIMITS.rMax, Math.max(LIMITS.rMin, orbit.radius));
    const sp = Math.sin(orbit.phi), cp = Math.cos(orbit.phi);
    camera.position.set(
      target.x + orbit.radius * sp * Math.sin(orbit.theta),
      target.y + orbit.radius * cp,
      target.z + orbit.radius * sp * Math.cos(orbit.theta),
    );
    camera.lookAt(target);
  }
  applyCamera();

  // ---- lighting ----
  scene.add(new THREE.AmbientLight(0x404040, 0.7));
  const hemi = new THREE.HemisphereLight(0x303040, 0x1a0f08, 0.5);
  scene.add(hemi);

  const stageLight = new THREE.PointLight(PALETTE.magenta, 60, 22, 2);
  stageLight.position.set(0, 4.2, -5.4);
  scene.add(stageLight);
  const stageLight2 = new THREE.SpotLight(PALETTE.magenta, 80, 25, Math.PI / 5, 0.4, 1.5);
  stageLight2.position.set(-2.5, 4.6, -4.2);
  stageLight2.target.position.set(0, 0.6, -5.6);
  scene.add(stageLight2, stageLight2.target);

  const barLight = new THREE.PointLight(PALETTE.gold, 40, 16, 2);
  barLight.position.set(6.4, 3.4, 0);
  scene.add(barLight);
  const blueShelf = new THREE.PointLight(PALETTE.blue, 25, 12, 2);
  blueShelf.position.set(6.8, 2.2, -2);
  scene.add(blueShelf);
  const warm = new THREE.PointLight(0xffb45e, 20, 14, 2);
  warm.position.set(-4, 3.6, 2.5);
  scene.add(warm);

  // ---- room shell ----
  const floorMat = new THREE.MeshStandardMaterial({ color: PALETTE.floor, roughness: 0.55, metalness: 0.15 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 16), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const wallMat = new THREE.MeshStandardMaterial({ color: PALETTE.brick, roughness: 0.9 });
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(20, 6, 0.4), wallMat);
  backWall.position.set(0, 3, -7.2);
  scene.add(backWall);
  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.4, 6, 16), new THREE.MeshStandardMaterial({ color: PALETTE.brickDark, roughness: 0.9 }));
  leftWall.position.set(-9.2, 3, 0);
  scene.add(leftWall);
  const rightWall = leftWall.clone();
  rightWall.position.x = 9.2;
  scene.add(rightWall);

  // Brick accent stripes on the back wall for texture.
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0x5a2b22, roughness: 0.95 });
  for (let i = 0; i < 5; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(20, 0.12, 0.1), stripeMat);
    s.position.set(0, 1 + i * 1.1, -6.98);
    scene.add(s);
  }

  // ---- Moe neon (additive wordmark so the dark bg stays invisible) ----
  const neonMat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  new THREE.TextureLoader().load('/assets/wordmark.webp?v=3', (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    neonMat.map = tex;
    neonMat.needsUpdate = true;
  });
  const neon = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.88), neonMat);
  neon.position.set(0, 3.6, -6.9);
  scene.add(neon);

  // ---- stage + drum kit ----
  const stage = new THREE.Mesh(new THREE.BoxGeometry(9, 0.5, 3.2), new THREE.MeshStandardMaterial({ color: 0x24160e, roughness: 0.8 }));
  stage.position.set(0, 0.25, -5.6);
  stage.receiveShadow = true;
  scene.add(stage);

  const drumMat = new THREE.MeshStandardMaterial({ color: 0x7a1030, roughness: 0.4, metalness: 0.3, emissive: 0x30060f, emissiveIntensity: 0.6 });
  const kick = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.5, 24), drumMat);
  kick.rotation.x = Math.PI / 2;
  kick.position.set(0, 0.85, -5.5);
  scene.add(kick);
  const tomGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.35, 20);
  [[-0.5, 1.35, -5.6], [0.5, 1.35, -5.6]].forEach((p) => {
    const t = new THREE.Mesh(tomGeo, drumMat);
    t.position.set(...p);
    scene.add(t);
  });
  const cymMat = new THREE.MeshStandardMaterial({ color: 0xd9b44a, roughness: 0.35, metalness: 0.8 });
  [[-1.2, 1.5, -5.4], [1.2, 1.5, -5.4]].forEach((p) => {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 24), cymMat);
    c.position.set(...p);
    scene.add(c);
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.4, 8), new THREE.MeshStandardMaterial({ color: PALETTE.metal }));
    stand.position.set(p[0], 0.8, p[2]);
    scene.add(stand);
  });

  // ---- bar counter (right) + backlit shelves + stools ----
  const barMat = new THREE.MeshStandardMaterial({ color: PALETTE.woodDark, roughness: 0.6 });
  const counter = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.1, 9), barMat);
  counter.position.set(6.6, 0.55, -0.5);
  counter.castShadow = true;
  scene.add(counter);
  const counterTop = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, 9.2), new THREE.MeshStandardMaterial({ color: 0x2a1a10, roughness: 0.35 }));
  counterTop.position.set(6.6, 1.16, -0.5);
  scene.add(counterTop);

  const shelfGreen = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 1.6), new THREE.MeshBasicMaterial({ color: PALETTE.green, transparent: true, opacity: 0.5 }));
  shelfGreen.rotation.y = -Math.PI / 2;
  shelfGreen.position.set(8.9, 2.4, -0.5);
  scene.add(shelfGreen);
  const shelfBlue = shelfGreen.clone();
  shelfBlue.material = new THREE.MeshBasicMaterial({ color: PALETTE.blue, transparent: true, opacity: 0.5 });
  shelfBlue.position.y = 3.6;
  scene.add(shelfBlue);

  const stoolMat = new THREE.MeshStandardMaterial({ color: PALETTE.metal, roughness: 0.5, metalness: 0.4 });
  for (let i = 0; i < 5; i++) {
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.12, 20), stoolMat);
    seat.position.set(5.5, 0.95, -4 + i * 1.8);
    scene.add(seat);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.9, 10), stoolMat);
    leg.position.set(5.5, 0.45, -4 + i * 1.8);
    scene.add(leg);
  }

  // ---- red banquettes (left) ----
  const banquetteMat = new THREE.MeshStandardMaterial({ color: PALETTE.red, roughness: 0.6 });
  const ban = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.0, 8), banquetteMat);
  ban.position.set(-8.2, 0.5, -0.5);
  scene.add(ban);
  const banBack = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.6, 8), banquetteMat);
  banBack.position.set(-8.7, 1.4, -0.5);
  scene.add(banBack);

  // ---- bunting across the ceiling ----
  const flagColors = [PALETTE.gold, PALETTE.magenta, PALETTE.blue, PALETTE.green, 0xff7a1a];
  for (let i = 0; i < 14; i++) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.6), new THREE.MeshBasicMaterial({ color: flagColors[i % flagColors.length], side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
    f.position.set(-8 + i * 1.2, 4.6 - Math.sin(i * 0.9) * 0.3, -6.4);
    f.rotation.y = 0.2;
    scene.add(f);
  }

  // ---- clickable tables ----
  const tables = await loadTables();
  const tableGroups = [];
  const clickTargets = [];

  // Spread the fetched tables across the floor in two rows + bar stools.
  const spots = [
    [-5.5, 2.6], [-2.2, 2.6], [1.2, 2.6], [4.2, 2.6],
    [-5.5, -1.6], [-2.2, -1.6], [1.2, -1.6], [4.2, -1.6],
  ];
  tables.forEach((t, i) => {
    const [x, z] = spots[i % spots.length];
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    const topMat = new THREE.MeshStandardMaterial({ color: PALETTE.wood, roughness: 0.5 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.12, 1.1), topMat);
    top.position.y = 0.95;
    top.castShadow = true;
    g.add(top);

    // X-legs
    const legMat = new THREE.MeshStandardMaterial({ color: PALETTE.metal, roughness: 0.6 });
    [[-0.5, 0.3], [0.5, -0.3]].forEach(([lx, rz]) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.0, 0.12), legMat);
      leg.position.set(lx, 0.45, 0);
      leg.rotation.z = rz;
      g.add(leg);
    });

    // two black cylinder stools
    [-1.1, 1.1].forEach((sx) => {
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.7, 16), stoolMat);
      st.position.set(sx, 0.35, 0);
      g.add(st);
    });

    // table number tent
    const tentMat = new THREE.MeshStandardMaterial({ color: 0x0d0d0f, roughness: 0.7 });
    const tent = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.06), tentMat);
    tent.position.set(0, 1.15, 0.3);
    g.add(tent);

    g.userData = { table: t, topMat };
    top.userData.group = g;
    tent.userData.group = g;
    tableGroups.push(g);
    clickTargets.push(top, tent);
    scene.add(g);
  });

  // ---- pointer interaction (orbit + tap-to-reserve) ----
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let down = null, moved = 0, hovered = null;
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
  el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; moved = 0; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', (e) => {
    if (down) {
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      moved += Math.abs(dx) + Math.abs(dy);
      orbit.theta -= dx * 0.005;
      orbit.phi -= dy * 0.004;
      down = { x: e.clientX, y: e.clientY };
      applyCamera();
    } else {
      setPointer(e);
      highlight(pick());
    }
  });
  el.addEventListener('pointerup', (e) => {
    const wasClick = down && moved < 8;
    down = null;
    if (wasClick) {
      setPointer(e);
      const g = pick();
      if (g) openReservation(g.userData.table);
    }
  });
  el.addEventListener('wheel', (e) => { e.preventDefault(); orbit.radius += e.deltaY * 0.01; applyCamera(); }, { passive: false });

  // pinch zoom
  let pinchDist = 0;
  el.addEventListener('touchmove', (e) => {
    if (e.touches.length === 2) {
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      if (pinchDist) { orbit.radius += (pinchDist - d) * 0.02; applyCamera(); }
      pinchDist = d;
    }
  }, { passive: true });
  el.addEventListener('touchend', () => { pinchDist = 0; });

  // ---- resize + render loop ----
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);

  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const t = clock.getElapsedTime();
    stageLight.intensity = 55 + Math.sin(t * 2.2) * 12;
    neon.material.opacity = 0.85 + Math.sin(t * 3.1) * 0.15;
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
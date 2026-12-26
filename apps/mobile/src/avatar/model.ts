// Builds the Moe "vinyl figure" from a recipe. Everything is generated in code:
// no model files to download and no third-party art.
import * as THREE from 'three';
import type { Recipe } from './recipe';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const smooth = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;

const SHAPES: Record<string, { rx: number; ry: number; rz: number; sq: number; jaw: number }> = {
  round: { rx: 1, ry: 1.04, rz: 0.94, sq: 2.3, jaw: 0.1 },
  oval: { rx: 0.92, ry: 1.12, rz: 0.92, sq: 2.15, jaw: 0.22 },
  square: { rx: 1.01, ry: 1.02, rz: 0.92, sq: 3.1, jaw: 0.04 },
};
type Shape = (typeof SHAPES)[string];

/** Point of the head's surface in a direction, pushed out by `off`. */
function surface(s: Shape, d: THREE.Vector3, off = 0) {
  const n = s.sq;
  const k = Math.pow(Math.pow(Math.abs(d.x), n) + Math.pow(Math.abs(d.y), n) + Math.pow(Math.abs(d.z), n), -1 / n);
  const low = Math.max(0, -d.y);
  const taper = 1 - s.jaw * low * low;
  const p = V(d.x * k * s.rx * taper, d.y * k * s.ry, d.z * k * s.rz * (1 - s.jaw * 0.3 * low * low));
  return p.addScaledVector(d, off);
}

/** Depth of the front of the head at (x, y): `surface` solved backwards. */
function frontZ(s: Shape, x: number, y: number) {
  const n = s.sq;
  const uy = Math.min(1, Math.abs(y) / s.ry);
  let low = 0;
  let uz = 0;
  for (let i = 0; i < 4; i++) {
    const ux = Math.abs(x) / (s.rx * (1 - s.jaw * low * low));
    const rest = 1 - ux ** n - uy ** n;
    if (rest <= 0) return 0.3; // beside the face
    uz = rest ** (1 / n);
    low = y < 0 ? uy / Math.hypot(ux, uy, uz) : 0;
  }
  return uz * s.rz * (1 - s.jaw * 0.3 * low * low);
}

/** A sphere grid reshaped vertex by vertex; `fn` gets each direction from the centre. */
function shell(fn: (d: THREE.Vector3) => THREE.Vector3, w = 128, h = 96) {
  const g = new THREE.SphereGeometry(1, w, h);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const d = V();
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize();
    const p = fn(d);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  g.computeVertexNormals();
  return g;
}

/** A tube that thins towards its tip: hair locks, brows, moustaches. */
function taper(points: THREE.Vector3[], r0: number, r1: number, seg = 24, radial = 8) {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(seg, false);
  const verts: number[] = [];
  const idx: number[] = [];
  const p = V();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    curve.getPointAt(t, p);
    const r = lerp(r0, r1, t);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const n = frames.normals[i];
      const b = frames.binormals[i];
      verts.push(
        p.x + r * (Math.cos(a) * n.x + Math.sin(a) * b.x),
        p.y + r * (Math.cos(a) * n.y + Math.sin(a) * b.y),
        p.z + r * (Math.cos(a) * n.z + Math.sin(a) * b.z),
      );
    }
  }
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const c = a + radial + 1;
      idx.push(a, a + 1, c, c, a + 1, c + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const std = (color: string | number, roughness = 0.55, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
const metal = (color = 0xd9d9de) => new THREE.MeshStandardMaterial({ color, roughness: 0.25, metalness: 0.95 });
const shade = (hex: string, k: number) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Small repeatable noise, so the same recipe always grows the same hair. */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

export function buildAvatar(recipe: Recipe): THREE.Group {
  const root = new THREE.Group();
  const s = SHAPES[recipe.head] ?? SHAPES.round;
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  };

  const skin = std(recipe.skin, 0.62);
  const skinShade = std(shade(recipe.skin, 0.86), 0.62);
  const hairMat = std(recipe.hairColor, 0.48);
  const ink = std(0x17110f, 0.35);
  const leatherMat = std(0x17161a, 0.32);

  // ── head, with blush, stubble and face paint drawn on its texture ──────────
  const faceMap = canvasTexture(1024, 512, (c) => {
    c.fillStyle = recipe.skin;
    c.fillRect(0, 0, 1024, 512);
    // canvas position of a point seen from the front at (x, y) on a unit head
    const at = (x: number, y: number): [number, number] => {
      const d = V(x, y, Math.sqrt(Math.max(0.05, 1 - x * x - y * y))).normalize();
      const phi = Math.atan2(d.z, -d.x);
      return [(phi / (Math.PI * 2)) * 1024, (Math.acos(d.y) / Math.PI) * 512];
    };
    for (const side of [-1, 1]) {
      const [x, y] = at(side * 0.54, -0.2);
      const g = c.createRadialGradient(x, y, 2, x, y, 46);
      g.addColorStop(0, 'rgba(226,82,82,0.32)');
      g.addColorStop(1, 'rgba(226,82,82,0)');
      c.fillStyle = g;
      c.fillRect(x - 50, y - 50, 100, 100);
    }
    if (recipe.beard === 'stubble') {
      const r = rng(7);
      c.fillStyle = shade(recipe.hairColor, 0.8);
      c.globalAlpha = 0.5;
      for (let i = 0; i < 2600; i++) {
        const x = r() * 1.6 - 0.8;
        const y = -0.2 - r() * 0.74;
        const lips = x * x / 0.12 + (y + 0.44) * (y + 0.44) / 0.02 < 1;
        if (lips || x * x + y * y > 0.93) continue;
        const [px, py] = at(x, y);
        c.fillRect(px, py, 2.2, 2.2);
      }
      c.globalAlpha = 1;
    }
    const poly = (pts: [number, number][], fill: string) => {
      c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(...at(x, y)) : c.moveTo(...at(x, y))));
      c.closePath();
      c.fillStyle = fill;
      c.fill();
    };
    if (recipe.paint === 'bolt') {
      poly([[0.56, 0.68], [0.2, 0.08], [0.38, 0.1], [0.22, -0.42], [0.66, 0.2], [0.46, 0.18], [0.76, 0.6]], '#e0243a');
    } else if (recipe.paint === 'star') {
      const pts: [number, number][] = [];
      for (let i = 0; i < 10; i++) {
        const a = Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 ? 0.19 : 0.46;
        pts.push([-0.34 + Math.cos(a) * r, 0.07 + Math.sin(a) * r]);
      }
      poly(pts, '#141216');
    } else if (recipe.paint === 'stripes') {
      for (const side of [-1, 1]) {
        for (const dy of [0, -0.1]) {
          poly([[side * 0.36, -0.13 + dy], [side * 0.72, -0.08 + dy], [side * 0.72, -0.13 + dy], [side * 0.36, -0.18 + dy]], '#141216');
        }
      }
    }
  });
  add(shell((d) => surface(s, d), 144, 108), std(0xffffff, 0.62, { map: faceMap }));

  /** The point on the front of the face at (x, y), lifted `lift` towards the camera. */
  const face = (x: number, y: number, lift = 0) => V(x, y, frontZ(s, x, y) + lift);

  // ── ears ──────────────────────────────────────────────────────────────────
  const earX = s.rx * 0.98;
  for (const side of [-1, 1]) {
    const ear = add(new THREE.SphereGeometry(0.21, 32, 24), skin, side * earX, -0.08, -0.04);
    ear.scale.set(0.6, 1, 0.8);
    const inner = add(new THREE.TorusGeometry(0.095, 0.028, 10, 24, Math.PI * 1.5), skinShade, side * (earX + 0.11), -0.08, -0.02);
    inner.rotation.set(0, side * 1.45, side * 0.7);
  }

  // ── eyes and brows ────────────────────────────────────────────────────────
  const EX = 0.34;
  const EY = 0.07;
  const white = std(0xfbf8f2, 0.2);
  const iris = std(recipe.eyeColor, 0.18);
  const arc = (cx: number, cy: number, w: number, bend: number, r: number, lift = 0.035) =>
    taper([-1, -0.5, 0, 0.5, 1].map((t) => face(cx + t * w, cy + bend * (1 - t * t), lift)), r, r, 20, 8);

  for (const side of [-1, 1]) {
    const x = side * EX;
    const closed = recipe.eyes === 'happy' || (recipe.eyes === 'wink' && side === 1);
    if (closed) {
      add(arc(x, EY - 0.02, 0.14, 0.09, 0.03), ink);
      continue;
    }
    const base = face(x, EY);
    if (recipe.eyes === 'dots') {
      const e = add(new THREE.SphereGeometry(0.095, 32, 24), ink, x, EY, base.z - 0.01);
      e.scale.set(0.9, 1.2, 0.6);
      add(new THREE.SphereGeometry(0.028, 12, 10), std(0xffffff, 0.2, { emissive: 0x999999 }), x + 0.03, EY + 0.045, base.z + 0.055);
      continue;
    }
    const eye = add(new THREE.SphereGeometry(0.17, 40, 30), white, x, EY, base.z - 0.075);
    eye.scale.set(1, 1.08, 0.7);
    const i = add(new THREE.SphereGeometry(0.092, 32, 24), iris, x - side * 0.012, EY - 0.005, base.z + 0.018);
    i.scale.z = 0.45;
    const p = add(new THREE.SphereGeometry(0.05, 24, 18), ink, x - side * 0.014, EY - 0.005, base.z + 0.055);
    p.scale.z = 0.4;
    add(new THREE.SphereGeometry(0.026, 12, 10), std(0xffffff, 0.2, { emissive: 0xbbbbbb }), x + 0.035, EY + 0.04, base.z + 0.072);
    if (recipe.eyes === 'chill' || recipe.eyes === 'fierce') {
      const lid = add(new THREE.SphereGeometry(0.182, 40, 24, 0, Math.PI * 2, 0, Math.PI / 2), skinShade, x, EY + 0.004, base.z - 0.072);
      lid.scale.set(1, 1.08, 0.74);
      lid.rotation.x = recipe.eyes === 'chill' ? 0.14 : 0.22;
      lid.rotation.z = recipe.eyes === 'fierce' ? side * 0.34 : 0;
    }
  }
  {
    const b = recipe.brows;
    for (const side of [-1, 1]) {
      const inner = b === 'angry' ? -0.085 : b === 'raised' ? 0.02 : 0;
      const outer = b === 'angry' ? 0.05 : b === 'raised' && side === 1 ? 0.07 : 0;
      const y = 0.36 + (b === 'raised' && side === 1 ? 0.04 : 0);
      const pts = [
        face(side * 0.17, y + inner, 0.035),
        face(side * 0.33, y + 0.04 + (inner + outer) / 2, 0.045),
        face(side * 0.52, y - 0.01 + outer, 0.035),
      ];
      const thick = b === 'thick' || b === 'angry';
      add(taper(pts, thick ? 0.058 : 0.034, thick ? 0.028 : 0.014), std(shade(recipe.hairColor, 0.8), 0.55));
    }
  }

  // ── nose ──────────────────────────────────────────────────────────────────
  {
    const tip = face(0, -0.17);
    if (recipe.nose === 'straight') {
      add(taper([face(0, 0.06, -0.02), face(0, -0.07, 0.06), V(0, -0.17, tip.z + 0.12)], 0.035, 0.09, 16, 16), skin);
      add(new THREE.SphereGeometry(0.09, 24, 18), skin, 0, -0.17, tip.z + 0.12);
    } else {
      const wide = recipe.nose === 'wide';
      const n = add(new THREE.SphereGeometry(wide ? 0.125 : 0.11, 32, 24), skin, 0, -0.16, tip.z + 0.025);
      n.scale.set(wide ? 1.35 : 1, 0.85, 0.9);
    }
  }

  // ── mouth ─────────────────────────────────────────────────────────────────
  const lip = std(shade(recipe.skin, 0.55), 0.4);
  const tongue = std(0xd94f63, 0.4);
  const MY = -0.45;
  /** A shape drawn flat and then wrapped onto the face. */
  const decal = (shape: THREE.Shape, mat: THREE.Material, lift: number) => {
    const g = new THREE.ShapeGeometry(shape, 24);
    // refine so the flat triangles can follow the curve of the face
    const flat = g.toNonIndexed();
    let tris = Array.from(flat.attributes.position.array as Float32Array);
    for (let pass = 0; pass < 3; pass++) {
      const next: number[] = [];
      for (let i = 0; i < tris.length; i += 9) {
        const a = V(tris[i], tris[i + 1], 0);
        const b = V(tris[i + 3], tris[i + 4], 0);
        const c = V(tris[i + 6], tris[i + 7], 0);
        const ab = a.clone().add(b).multiplyScalar(0.5);
        const bc = b.clone().add(c).multiplyScalar(0.5);
        const ca = c.clone().add(a).multiplyScalar(0.5);
        for (const v of [a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca]) next.push(v.x, v.y, 0);
      }
      tris = next;
    }
    for (let i = 0; i < tris.length; i += 3) tris[i + 2] = face(tris[i], tris[i + 1], lift).z;
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3));
    out.computeVertexNormals();
    g.dispose();
    flat.dispose();
    return add(out, mat);
  };
  if (recipe.mouth === 'smile') add(arc(0, MY, 0.21, -0.09, 0.028), lip);
  else if (recipe.mouth === 'serious') add(arc(0, MY - 0.03, 0.15, 0, 0.028), lip);
  else if (recipe.mouth === 'smirk') {
    add(taper([face(-0.18, MY - 0.05, 0.03), face(0.02, MY - 0.06, 0.035), face(0.22, MY + 0.04, 0.03)], 0.026, 0.03), lip);
  } else if (recipe.mouth === 'sing') {
    const open = new THREE.Shape();
    open.absellipse(0, MY - 0.04, 0.14, 0.17, 0, Math.PI * 2, false, 0);
    decal(open, std(0x3a0d14, 0.6), 0.012);
    const t = new THREE.Shape();
    t.absellipse(0, MY - 0.14, 0.09, 0.055, 0, Math.PI * 2, false, 0);
    decal(t, tongue, 0.022);
    const ring = Array.from({ length: 25 }, (_, i) => {
      const a = (i / 24) * Math.PI * 2;
      return face(Math.cos(a) * 0.145, MY - 0.04 + Math.sin(a) * 0.175, 0.02);
    });
    add(taper(ring, 0.026, 0.026, 48, 8), lip);
  } else {
    const open = new THREE.Shape();
    open.moveTo(-0.26, MY + 0.03);
    open.quadraticCurveTo(0, MY - 0.03, 0.26, MY + 0.03);
    open.quadraticCurveTo(0.2, MY - 0.22, 0, MY - 0.22);
    open.quadraticCurveTo(-0.2, MY - 0.22, -0.26, MY + 0.03);
    decal(open, std(0x45101a, 0.6), 0.012);
    const teeth = new THREE.Shape();
    teeth.moveTo(-0.23, MY + 0.015);
    teeth.quadraticCurveTo(0, MY - 0.035, 0.23, MY + 0.015);
    teeth.quadraticCurveTo(0, MY - 0.19, -0.23, MY + 0.015);
    decal(teeth, std(0xfffdf6, 0.25), 0.022);
    add(taper([face(-0.265, MY + 0.035, 0.022), face(0, MY + 0.004, 0.03), face(0.265, MY + 0.035, 0.022)], 0.02, 0.02), lip);
    if (recipe.mouth === 'tongue') {
      const t = add(new THREE.SphereGeometry(0.13, 32, 20), tongue, 0.02, MY - 0.22, face(0, MY - 0.2).z + 0.035);
      t.scale.set(0.95, 1.15, 0.38);
      t.rotation.x = -0.25;
    }
  }

  // ── facial hair ───────────────────────────────────────────────────────────
  const beard = recipe.beard;
  if (beard === 'full' || beard === 'long' || beard === 'goatee') {
    const chinOnly = beard === 'goatee';
    add(
      shell((d) => {
        const az = Math.abs(Math.atan2(d.x, d.z));
        const top = chinOnly ? -0.6 : lerp(-0.5, 0.0, smooth(az, 0.35, 1.3));
        const side = chinOnly ? 1 - smooth(az, 0.3, 0.5) : 1 - smooth(az, 1.35, 1.6);
        const m = (1 - smooth(d.y, top - 0.06, top + 0.05)) * side;
        const lumps = 0.012 * Math.sin(d.x * 34) * Math.sin(d.y * 29 + d.z * 17);
        return surface(s, d, lerp(-0.05, (chinOnly ? 0.05 : 0.075) + lumps, m));
      }),
      hairMat,
    );
    if (beard === 'long') {
      const r = rng(11);
      for (let i = 0; i < 17; i++) {
        const x = -0.46 + (i / 16) * 0.92;
        const len = 0.75 - Math.abs(x) * 0.8 + r() * 0.12;
        const a = face(x, -0.78 * s.ry + Math.abs(x) * 0.22, -0.02);
        add(taper([a, V(x * 0.85, a.y - len * 0.5, a.z + 0.08), V(x * 0.6, a.y - len, a.z - 0.02)], 0.13, 0.012), hairMat);
      }
    }
  }
  if (['mustache', 'handlebar', 'goatee', 'full', 'long'].includes(beard)) {
    for (const side of [-1, 1]) {
      const lift = beard === 'full' || beard === 'long' ? 0.11 : 0.055;
      const pts = [face(side * 0.015, -0.29, lift), face(side * 0.17, -0.32, lift + 0.01), face(side * 0.32, -0.42, lift)];
      if (beard === 'handlebar') pts.push(face(side * 0.44, -0.4, lift), face(side * 0.48, -0.3, lift + 0.02));
      add(taper(pts, 0.075, 0.014), hairMat);
    }
  }

  // ── hair ──────────────────────────────────────────────────────────────────
  const hat = recipe.headgear;
  const covered = hat === 'bandana' || hat === 'beanie' || hat === 'cap' || hat === 'cowboy' || hat === 'tophat';
  const hatLine = (d: THREE.Vector3) => lerp(0.2, 0.5, (d.z + 1) / 2);
  const style = recipe.hair;

  if (style !== 'bald') {
    const sideLow = style === 'bob' ? -0.55 : style === 'long' || style === 'shag' ? -0.35 : 0.1;
    const backLow = style === 'long' || style === 'shag' || style === 'bob' ? -0.7 : -0.42;
    const front = style === 'bob' ? 0.45 : style === 'shag' ? 0.55 : style === 'curly' ? 0.58 : 0.64;
    const thick: Record<string, number> = { buzz: 0.018, quiff: 0.07, shag: 0.13, long: 0.11, curly: 0.08, mohawk: 0.012, spikes: 0.06, bob: 0.13, ponytail: 0.07, bun: 0.07 };
    const hairline = (az: number) =>
      az < 1.25 ? lerp(front, front - 0.1, smooth(az, 0.4, 1.0)) - smooth(az, 1.0, 1.25) * (front - 0.1 - Math.max(sideLow, 0.22))
        : az < 2.2 ? lerp(Math.max(sideLow, 0.22), sideLow, smooth(az, 1.25, 1.65))
          : lerp(sideLow, backLow, smooth(az, 2.2, 2.8));
    const cap = shell((d) => {
      const az = Math.abs(Math.atan2(d.x, d.z));
      let line = hairline(az);
      if (style === 'bob' && az < 0.95) line = front + 0.05 * Math.sin(d.x * 22);
      if (style === 'shag' && az < 1.0) line = front - 0.07 + 0.14 * d.x + 0.05 * Math.sin(d.x * 17);
      const m = smooth(d.y, line - 0.035, line + 0.035);
      let t = thick[style] ?? 0.06;
      if (style === 'quiff') t += 0.4 * Math.exp(-((d.x * d.x) / 0.22 + (d.y - 0.8) ** 2 / 0.07 + (d.z - 0.6) ** 2 / 0.12));
      if (style === 'shag' || style === 'long') t += 0.025 * Math.sin(Math.atan2(d.x, d.z) * 23 + d.y * 6);
      if (style === 'bob') t += 0.012 * Math.sin(Math.atan2(d.x, d.z) * 40);
      if (covered) t = lerp(t, 0.02, smooth(d.y, hatLine(d) - 0.2, hatLine(d) - 0.05));
      return surface(s, d, lerp(-0.06, t, m));
    }, 160, 120);
    add(cap, style === 'buzz' || style === 'mohawk' ? std(recipe.hairColor, 0.9, { transparent: true, opacity: 0.82 }) : hairMat);

    const dir = (az: number, y: number) => {
      const r = Math.sqrt(1 - y * y);
      return V(Math.sin(az) * r, y, Math.cos(az) * r);
    };
    const r = rng(3);

    if (style === 'long' || style === 'shag') {
      const long = style === 'long';
      const bottom = long ? -1.65 : -1.0;
      const count = 30;
      for (let i = 0; i < count; i++) {
        // locks from one temple, round the back, to the other
        const az = 1.3 + (i / (count - 1)) * (Math.PI * 2 - 2.6);
        const a = surface(s, dir(az, 0.34), 0.05);
        const b = surface(s, dir(az, -0.2), 0.15);
        const wave = (r() - 0.5) * 0.2;
        const end = V(Math.sin(az) * (s.rx + (long ? 0.18 : 0.14)) + wave, bottom + r() * 0.3, Math.cos(az) * s.rz * (long ? 0.85 : 0.95));
        const mid = b.clone().lerp(end, 0.5).add(V(-wave * 0.7, 0, 0));
        add(taper([a, b, mid, end], long ? 0.17 : 0.15, 0.015), hairMat);
      }
    }
    if (style === 'curly') {
      const curl = new THREE.IcosahedronGeometry(0.125, 2);
      const list: THREE.Matrix4[] = [];
      const dummy = new THREE.Object3D();
      const N = 440;
      for (let i = 0; i < N; i++) {
        const y = 1 - (i / (N - 1)) * 1.5;
        const az = i * 2.39996;
        const d = dir(az, y);
        const a = Math.abs(Math.atan2(d.x, d.z));
        if (y < hairline(a) + 0.02 || (covered && y > hatLine(d) - 0.15)) continue;
        dummy.position.copy(surface(s, d, 0.11 + r() * 0.14));
        dummy.scale.setScalar(0.85 + r() * 0.4);
        dummy.updateMatrix();
        list.push(dummy.matrix.clone());
      }
      const inst = new THREE.InstancedMesh(curl, hairMat, list.length);
      list.forEach((m, i) => inst.setMatrixAt(i, m));
      root.add(inst);
    }
    if (style === 'mohawk' && !covered) {
      for (let i = 0; i < 11; i++) {
        const a = -0.6 + (i / 10) * 2.9; // angle over the skull, front to nape
        const d = V(0, Math.cos(a), -Math.sin(a)).normalize();
        const h = 0.72 - Math.abs(i - 4) * 0.045;
        const base = surface(s, d, -0.05);
        const tip = surface(s, d, h).add(V(0, 0.02, -0.12));
        add(taper([base, base.clone().lerp(tip, 0.55).add(V(0, 0.03, 0.02)), tip], 0.17, 0.006, 16, 10), hairMat).scale.x = 0.75;
      }
    }
    if (style === 'spikes' && !covered) {
      const N = 70;
      for (let i = 0; i < N; i++) {
        const y = 1 - (i / N) * 0.75;
        const d = dir(i * 2.39996, Math.min(y, 0.999));
        if (y < hairline(Math.abs(Math.atan2(d.x, d.z))) + 0.05) continue;
        const base = surface(s, d, 0);
        const tip = surface(s, d, 0.34 + r() * 0.16).add(V((r() - 0.5) * 0.14, 0.08, (r() - 0.5) * 0.1));
        add(taper([base, base.clone().lerp(tip, 0.5), tip], 0.13, 0.004, 10, 8), hairMat);
      }
    }
    if (style === 'ponytail') {
      const a = surface(s, dir(Math.PI - 0.5, 0.2), 0.02);
      add(taper([a, V(s.rx * 0.95, 0.1, -0.85), V(s.rx * 1.25, -0.5, -0.55), V(s.rx * 1.12, -1.15, -0.25)], 0.26, 0.02, 32, 14), hairMat);
      add(new THREE.SphereGeometry(0.16, 20, 16), std(0xc1272d, 0.5), a.x + 0.2, a.y - 0.02, a.z - 0.18);
    }
    if (style === 'bun' && !covered) {
      const top = surface(s, V(0, 0.92, -0.39).normalize(), 0.24);
      add(new THREE.SphereGeometry(0.34, 32, 24), hairMat, top.x, top.y, top.z).scale.y = 0.85;
      const tie = add(new THREE.TorusGeometry(0.24, 0.045, 10, 32), ink, top.x, top.y - 0.19, top.z + 0.06);
      tie.rotation.x = Math.PI / 2 - 0.4;
    }
  }

  // ── headgear ──────────────────────────────────────────────────────────────
  if (hat === 'bandana' || hat === 'beanie' || hat === 'cap') {
    const color = hat === 'bandana' ? '#b3202c' : hat === 'beanie' ? '#2d3138' : '#121214';
    const mat = hat === 'bandana'
      ? std(0xffffff, 0.75, {
          map: canvasTexture(512, 256, (c) => {
            c.fillStyle = color;
            c.fillRect(0, 0, 512, 256);
            c.strokeStyle = 'rgba(255,240,225,0.85)';
            c.lineWidth = 2.5;
            for (let y = 0; y < 256; y += 26) {
              for (let x = (y / 26) % 2 ? 13 : 0; x < 512; x += 26) {
                c.beginPath();
                c.arc(x, y, 4, 0, Math.PI * 2);
                c.stroke();
              }
            }
          }),
        })
      : std(color, 0.85);
    add(
      shell((d) => {
        const line = hatLine(d);
        const m = smooth(d.y, line - 0.02, line + 0.02);
        let t = 0.09;
        if (hat === 'beanie') t += 0.16 * smooth(d.y, 0.6, 1) + 0.008 * Math.sin(Math.atan2(d.x, d.z) * 60);
        return surface(s, d, lerp(-0.06, t, m));
      }, 160, 120),
      mat,
    );
    const rim = Array.from({ length: 65 }, (_, i) => {
      const az = (i / 64) * Math.PI * 2;
      const y = lerp(0.2, 0.5, (Math.cos(az) * 0.88 + 1) / 2) + 0.03;
      const q = Math.sqrt(1 - y * y);
      return surface(s, V(Math.sin(az) * q, y, Math.cos(az) * q), 0.09);
    });
    if (hat === 'beanie') add(taper(rim, 0.075, 0.075, 96, 10), std('#3a3f48', 0.85));
    if (hat === 'bandana') {
      add(taper(rim, 0.025, 0.025, 96, 8), mat);
      const k = surface(s, V(0.8, 0.3, -0.52).normalize(), 0.13);
      add(new THREE.SphereGeometry(0.12, 20, 16), mat, k.x, k.y, k.z);
      add(taper([k, V(k.x + 0.22, k.y - 0.25, k.z - 0.05), V(k.x + 0.2, k.y - 0.55, k.z + 0.05)], 0.09, 0.01), mat);
      add(taper([k, V(k.x + 0.32, k.y - 0.05, k.z - 0.1), V(k.x + 0.45, k.y - 0.28, k.z - 0.1)], 0.08, 0.01), mat);
    }
    if (hat === 'cap') {
      const bill = add(new THREE.CylinderGeometry(0.55, 0.55, 0.06, 48, 1, false, Math.PI / 2, Math.PI), mat, 0, 0.3, -s.rz * 0.93);
      bill.scale.z = 1.05;
      bill.rotation.x = -0.18;
      const strap = add(new THREE.TorusGeometry(0.2, 0.03, 8, 32, Math.PI), ink);
      const p = surface(s, V(0, 0.52, 0.85).normalize(), 0.11);
      strap.position.set(p.x, p.y - 0.05, p.z);
      strap.rotation.x = -0.55;
    }
  }
  if (hat === 'cowboy' || hat === 'tophat') {
    const cowboy = hat === 'cowboy';
    const mat = std(cowboy ? '#7a4a26' : '#151417', cowboy ? 0.75 : 0.4, { side: THREE.DoubleSide });
    const group = new THREE.Group();
    const R = s.rx * 0.82;
    const profile = cowboy
      ? [[R, 0], [R * 0.96, 0.35], [R * 0.82, 0.62], [R * 0.55, 0.72], [R * 0.3, 0.64], [0.001, 0.6]]
      : [[R * 0.86, 0], [R * 0.82, 0.55], [R * 0.9, 1.02], [R * 0.86, 1.06], [0.001, 1.06]];
    group.add(new THREE.Mesh(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 64), mat));
    const brim = new THREE.RingGeometry(R * 0.84, cowboy ? 1.6 : 1.18, 72, 6);
    brim.rotateX(-Math.PI / 2);
    if (cowboy) {
      const pos = brim.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        pos.setY(i, 0.3 * smooth(Math.abs(x), 0.8, 1.6) - 0.02);
      }
      brim.computeVertexNormals();
    }
    group.add(new THREE.Mesh(brim, mat));
    const band = new THREE.Mesh(new THREE.CylinderGeometry(R * (cowboy ? 1.0 : 0.872), R * (cowboy ? 1.015 : 0.882), 0.18, 64, 1, true), std(cowboy ? '#2a1a10' : '#c1272d', 0.5));
    band.position.y = 0.11;
    group.add(band);
    group.position.set(0, s.ry * 0.57, -0.02);
    group.scale.z = s.rz / s.rx;
    group.rotation.set(-0.08, 0, 0.05);
    root.add(group);
  }
  if (hat === 'headphones') {
    const big = ['long', 'shag', 'bob', 'curly'].includes(style) ? 0.16 : 0;
    const x = s.rx + 0.12 + big;
    const bandPts = Array.from({ length: 15 }, (_, i) => {
      const a = (i / 14) * Math.PI;
      const up = style === 'mohawk' || style === 'spikes' || style === 'quiff' ? 0.55 : 0.25 + big;
      return V(Math.cos(a) * x, -0.05 + Math.sin(a) * (s.ry + up), -0.05);
    });
    add(taper(bandPts, 0.075, 0.075, 64, 12), leatherMat);
    for (const side of [-1, 1]) {
      const cup = add(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 48), leatherMat, side * x, -0.08, -0.03);
      cup.rotation.z = Math.PI / 2;
      const ring = add(new THREE.TorusGeometry(0.23, 0.045, 12, 48), std(0xf2b01e, 0.3, { metalness: 0.6 }), side * (x + 0.13), -0.08, -0.03);
      ring.rotation.y = Math.PI / 2;
    }
  }
  if (hat === 'eyepatch') {
    const at = face(-EX, EY + 0.01, 0.13);
    const patch = add(new THREE.SphereGeometry(0.23, 40, 24), std(0x151316, 0.75), at.x, at.y, at.z - 0.04);
    patch.scale.set(1, 0.95, 0.38);
    const strap = [V(-s.rx * 1.0, -0.14, 0.05), face(-0.8, -0.03, 0.05), at, face(0.02, 0.43, 0.06), face(0.55, 0.66, 0.11), V(s.rx * 0.86, 0.66, 0.1)];
    add(taper(strap, 0.028, 0.028, 48, 8), leatherMat);
  }

  // ── glasses ───────────────────────────────────────────────────────────────
  if (recipe.glasses !== 'none') {
    const kind = recipe.glasses;
    const frame = kind === 'aviator' ? metal(0xd8b25a) : kind === 'round' ? metal() : std(kind === 'star' ? '#ff3f8e' : '#111014', 0.25);
    const z = Math.max(face(EX, EY).z, face(0.12, EY).z) + 0.16;
    const outline = (side: number) => {
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i < 80; i++) {
        const a = (i / 80) * Math.PI * 2;
        let x = Math.cos(a);
        let y = Math.sin(a);
        if (kind === 'aviator') {
          x *= 0.25;
          y *= y < 0 ? 0.24 * (1 + 0.12 * -Math.sin(a * 2) * side) : 0.17;
        } else if (kind === 'wayfarer') {
          const n = 4;
          const k = Math.pow(Math.abs(x) ** n + Math.abs(y) ** n, -1 / n);
          x *= k * 0.25 * (y < 0 ? 0.9 : 1);
          y *= k * 0.18;
        } else if (kind === 'round') {
          x *= 0.2;
          y *= 0.2;
        } else {
          const t = ((i % 16) / 16) * 2;
          const radius = 0.14 + 0.17 * Math.abs(1 - t);
          x = Math.cos(a + Math.PI / 2) * radius;
          y = Math.sin(a + Math.PI / 2) * radius;
        }
        pts.push(new THREE.Vector2(x + side * EX, y + EY));
      }
      return pts;
    };
    for (const side of [-1, 1]) {
      const pts = outline(side);
      const lens = new THREE.ShapeGeometry(new THREE.Shape(pts));
      add(
        lens,
        new THREE.MeshPhysicalMaterial({
          color: kind === 'round' ? 0x9fc7ff : kind === 'star' ? 0x35102a : 0x14161c,
          roughness: 0.06,
          metalness: 0.35,
          transparent: true,
          opacity: kind === 'round' ? 0.24 : 0.88,
          side: THREE.DoubleSide,
        }),
        0,
        0,
        z,
      );
      const closed = [...pts, pts[0]].map((p) => V(p.x, p.y, z));
      add(taper(closed, 0.026, 0.026, 160, 8), frame);
      const hinge = V(side * (EX + (kind === 'star' ? 0.2 : 0.25)), EY + 0.06, z);
      add(taper([hinge, V(side * (s.rx * 0.93), 0.08, z * 0.62), V(side * (s.rx * 1.04), 0.08, 0.05)], 0.028, 0.022), frame);
    }
    add(taper([V(-0.11, EY + 0.07, z), V(0, EY + 0.11, z + 0.02), V(0.11, EY + 0.07, z)], 0.022, 0.022), frame);
  }

  // ── jewellery and piercings ───────────────────────────────────────────────
  const ring = (radius: number, tube: number, x: number, y: number, z: number, ry = 0) => {
    const m = add(new THREE.TorusGeometry(radius, tube, 12, 36), metal(), x, y, z);
    m.rotation.y = ry;
    return m;
  };
  for (const side of [-1, 1]) {
    const x = side * (earX + 0.1);
    if (recipe.earrings === 'hoop') ring(0.11, 0.024, x, -0.34, 0.02, side * 0.9);
    if (recipe.earrings === 'stud') add(new THREE.SphereGeometry(0.052, 20, 16), metal(), x, -0.24, 0.04);
    if (recipe.earrings === 'plug') {
      ring(0.075, 0.032, x, -0.23, 0.02, side * 1.25);
      add(new THREE.SphereGeometry(0.052, 16, 12), ink, x - side * 0.02, -0.23, 0.02).scale.x = 0.4;
    }
  }
  if (recipe.piercing === 'septum') ring(0.058, 0.015, 0, -0.262, face(0, -0.17).z + 0.09);
  if (recipe.piercing === 'nostril') add(new THREE.SphereGeometry(0.032, 16, 12), metal(), 0.12, -0.18, face(0.12, -0.18).z + 0.08);
  if (recipe.piercing === 'lip') ring(0.048, 0.015, 0.13, MY - 0.11, face(0.13, MY - 0.11).z + 0.045, 0.5);

  // ── neck, shoulders and clothes ───────────────────────────────────────────
  add(new THREE.CylinderGeometry(0.36, 0.42, 0.75, 48), skinShade, 0, -s.ry - 0.08, -0.1);

  const outfit = recipe.outfit;
  const cloth =
    outfit === 'leather' ? std(0x1b1a1f, 0.3)
      : outfit === 'denim' ? std(0x35577f, 0.85)
        : outfit === 'tee' ? std(0x1d1c20, 0.85)
          : std(0xffffff, 0.85, {
              map: canvasTexture(512, 256, (c) => {
                c.fillStyle = '#8e1f26';
                c.fillRect(0, 0, 512, 256);
                c.fillStyle = 'rgba(15,10,12,0.55)';
                for (let x = 0; x < 512; x += 40) c.fillRect(x, 0, 18, 256);
                for (let y = 0; y < 256; y += 40) c.fillRect(0, y, 512, 18);
                c.fillStyle = 'rgba(255,230,200,0.35)';
                for (let x = 29; x < 512; x += 40) c.fillRect(x, 0, 2, 256);
                for (let y = 29; y < 256; y += 40) c.fillRect(0, y, 512, 2);
              }),
            });
  const TOP = -1.3;
  const bustPts = [[1.5, -2.7], [1.46, -2.05], [1.28, -1.72], [0.9, -1.48], [0.52, TOP - 0.02], [0.4, TOP]];
  const DEPTH = 0.55;
  add(new THREE.LatheGeometry(bustPts.map(([x, y]) => new THREE.Vector2(x, y)), 72), cloth, 0, 0, -0.1).scale.z = DEPTH;
  /** Front surface of the shoulders at (x, y). */
  const chest = (x: number, y: number, lift = 0.02) => {
    let R = 0.4;
    for (let i = 0; i < bustPts.length - 1; i++) {
      const [x0, y0] = bustPts[i];
      const [x1, y1] = bustPts[i + 1];
      if (y >= y0 && y <= y1) R = lerp(x0, x1, (y - y0) / (y1 - y0));
    }
    return V(x, y, -0.1 + Math.sqrt(Math.max(0.01, R * R - x * x)) * DEPTH + lift);
  };
  const collar = add(new THREE.TorusGeometry(0.44, 0.055, 12, 48), outfit === 'tee' ? std(0x2b2a30, 0.85) : cloth, 0, TOP, -0.1);
  collar.rotation.x = Math.PI / 2 + 0.12;
  collar.scale.y = 0.82;

  if (outfit === 'tee') {
    const bolt = new THREE.Shape(
      [[0.08, 0.26], [-0.14, -0.04], [-0.01, -0.03], [-0.08, -0.28], [0.17, 0.05], [0.04, 0.04]].map(([x, y]) => new THREE.Vector2(x, y)),
    );
    const g = new THREE.ShapeGeometry(bolt);
    add(g, std(0xf2b01e, 0.6, { emissive: 0x3a2a00 }), 0, -1.86, chest(0, -1.78).z + 0.02).rotation.x = -0.28;
  } else {
    // shirt under an open jacket, lapels and hardware
    const open = [chest(-0.3, TOP - 0.08), chest(-0.16, -1.65), chest(0, -2.1), chest(0.16, -1.65), chest(0.3, TOP - 0.08)];
    if (outfit !== 'flannel') {
      const v = new THREE.BufferGeometry().setFromPoints([open[0], open[1], open[4], open[4], open[1], open[3], open[1], open[2], open[3]]);
      v.computeVertexNormals();
      add(v, std(outfit === 'denim' ? 0x161518 : 0xd9d4cb, 0.8, { side: THREE.DoubleSide }), 0, 0, 0.02);
    }
    for (const side of [-1, 1]) {
      add(
        taper([chest(side * 0.34, TOP - 0.06, 0.05), chest(side * 0.34, -1.62, 0.07), chest(side * 0.04, -2.12, 0.05)], 0.095, 0.03, 24, 6),
        cloth,
      );
    }
    if (outfit === 'flannel') {
      for (const y of [-1.55, -1.8, -2.05]) add(new THREE.SphereGeometry(0.045, 16, 12), ink, 0, y, chest(0, y).z + 0.03);
    } else {
      for (const [x, y] of [[-0.78, -1.75], [-0.68, -1.9], [0.8, -1.78]]) {
        const p = chest(x, y, 0.04);
        add(new THREE.SphereGeometry(0.06, 20, 16), metal(outfit === 'denim' ? 0xe0243a : 0xd9d9de), p.x, p.y, p.z).scale.z = 0.5;
      }
      if (outfit === 'leather') {
        add(taper([chest(0.5, -1.62, 0.02), chest(0.72, -2.05, 0.03), chest(0.82, -2.45, 0.02)], 0.022, 0.022), metal());
      }
    }
  }

  const neckline = (drop: number, lift: number) =>
    Array.from({ length: 25 }, (_, i) => {
      const t = -1 + i / 12;
      const y = TOP + 0.06 - drop * (1 - t * t);
      const x = t * 0.43;
      return V(x, y, Math.max(chest(x, Math.min(y, TOP), lift).z, -0.1 + Math.sqrt(Math.max(0, 0.19 - x * x)) + lift));
    });
  if (recipe.neck === 'chain' || recipe.neck === 'pick') {
    const pts = neckline(recipe.neck === 'chain' ? 0.5 : 0.62, 0.09);
    if (recipe.neck === 'chain') {
      const curve = new THREE.CatmullRomCurve3(pts);
      const link = new THREE.TorusGeometry(0.045, 0.016, 8, 16);
      const mat = metal();
      for (let i = 0; i <= 28; i++) {
        const p = curve.getPointAt(i / 28);
        const m = add(link, mat, p.x, p.y, p.z);
        m.rotation.set(i % 2 ? 0.9 : 0, 0, Math.atan2(curve.getTangentAt(i / 28).y, curve.getTangentAt(i / 28).x));
      }
    } else {
      add(taper(pts, 0.016, 0.016, 48, 6), ink);
      const pick = new THREE.Shape();
      pick.moveTo(-0.13, 0.05);
      pick.quadraticCurveTo(0, 0.14, 0.13, 0.05);
      pick.quadraticCurveTo(0.07, -0.13, 0, -0.18);
      pick.quadraticCurveTo(-0.07, -0.13, -0.13, 0.05);
      const g = new THREE.ExtrudeGeometry(pick, { depth: 0.035, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 });
      add(g, std(0xf2b01e, 0.25, { metalness: 0.7 }), 0, pts[12].y - 0.07, pts[12].z);
    }
  }
  if (recipe.neck === 'choker') {
    const band = add(new THREE.CylinderGeometry(0.425, 0.43, 0.13, 48, 1, true), std(0x111014, 0.35, { side: THREE.DoubleSide }), 0, TOP + 0.14, -0.1);
    const cone = new THREE.ConeGeometry(0.04, 0.12, 12);
    const mat = metal();
    for (let i = -4; i <= 4; i++) {
      const a = i * 0.3;
      const m = add(cone, mat, Math.sin(a) * 0.48, band.position.y, -0.1 + Math.cos(a) * 0.48);
      m.quaternion.setFromUnitVectors(V(0, 1, 0), V(Math.sin(a), 0, Math.cos(a)));
    }
  }

  return root;
}

/** Frees every GPU resource of a built avatar. */
export function disposeAvatar(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const m of ([] as THREE.Material[]).concat(mesh.material)) {
      (m as THREE.MeshStandardMaterial).map?.dispose();
      m.dispose();
    }
    (obj as THREE.InstancedMesh).isInstancedMesh && (obj as THREE.InstancedMesh).dispose();
  });
}

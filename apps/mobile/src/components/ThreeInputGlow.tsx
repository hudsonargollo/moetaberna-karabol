import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import * as THREE from 'three';
import { useReducedMotion } from '../lib/motion';

/**
 * The search bar's three.js touch: square sparks racing the field's border —
 * gold up front with a pink chaser, each with a soft halo. They live strictly
 * on the perimeter path a few pixels inside the edge, so the magnifier, the
 * typed text and the clear button stay clean. Web-only; native keeps the flat
 * gold border.
 */
const SPARKS = [
  { color: 0xffd60a, opacity: 0.95, size: 3.5, phase: 0, lapsPerSec: 0.16 },
  { color: 0xffd60a, opacity: 0.55, size: 3, phase: 0.35, lapsPerSec: 0.12 },
  { color: 0xff5c9a, opacity: 0.5, size: 2.5, phase: 0.7, lapsPerSec: 0.09 },
];
const INSET = 3;

export function ThreeInputGlow() {
  const hostRef = useRef<any>(null);

  const reduced = useReducedMotion();

  useEffect(() => {
    if (Platform.OS !== 'web' || reduced) return;
    const host = hostRef.current;
    if (!host || typeof document === 'undefined') return;

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    host.appendChild(canvas);

    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const scene = new THREE.Scene();
    // Screen-pixel coordinates: left 0, right w, top 0, bottom h.
    const camera = new THREE.OrthographicCamera(0, 1, 1, 0, -10, 10);

    const sparks = SPARKS.map((s) => {
      const mk = (size: number, opacity: number) => {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
        const mat = new THREE.PointsMaterial({
          color: s.color,
          size,
          sizeAttenuation: false,
          transparent: true,
          opacity,
          depthWrite: false,
        });
        const pts = new THREE.Points(geo, mat);
        scene.add(pts);
        return { geo, mat, pts };
      };
      return { core: mk(s.size, s.opacity), halo: mk(s.size * 3, s.opacity * 0.22), ...s };
    });

    let boxW = 0;
    let boxH = 0;
    let len = 0;
    const tmp = new Float32Array(2);

    // p in [0,1) → [x,y] on the inset rectangle's perimeter, clockwise from top-left.
    const perimeter = (p: number) => {
      let d = (((p % 1) + 1) % 1) * len;
      if (d < boxW) {
        tmp[0] = INSET + d;
        tmp[1] = INSET;
      } else if ((d -= boxW) < boxH) {
        tmp[0] = INSET + boxW;
        tmp[1] = INSET + d;
      } else if ((d -= boxH) < boxW) {
        tmp[0] = INSET + boxW - d;
        tmp[1] = INSET + boxH;
      } else {
        d -= boxW;
        tmp[0] = INSET;
        tmp[1] = INSET + boxH - d;
      }
    };

    const layout = () => {
      const w = host.clientWidth || window.innerWidth;
      const h = host.clientHeight || window.innerHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.left = 0;
      camera.right = w;
      camera.top = 0;
      camera.bottom = h;
      camera.updateProjectionMatrix();
      boxW = Math.max(0, w - 2 * INSET);
      boxH = Math.max(0, h - 2 * INSET);
      len = 2 * (boxW + boxH);
    };
    layout();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(layout) : null;
    if (ro) ro.observe(host);
    else window.addEventListener('resize', layout);

    const clock = new THREE.Clock();
    let raf = 0;
    const tick = () => {
      const t = clock.getElapsedTime();
      for (const s of sparks) {
        perimeter(t * s.lapsPerSec + s.phase);
        for (const part of [s.core, s.halo]) {
          const arr = part.geo.attributes.position.array as Float32Array;
          arr[0] = tmp[0];
          arr[1] = tmp[1];
          part.geo.attributes.position.needsUpdate = true;
        }
      }
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    const onVisible = () => {
      if (document.hidden) cancelAnimationFrame(raf);
      else raf = requestAnimationFrame(tick);
    };
    document.addEventListener('visibilitychange', onVisible);
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisible);
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', layout);
      if (canvas.parentNode === host) host.removeChild(canvas);
      for (const s of sparks) {
        for (const part of [s.core, s.halo]) {
          scene.remove(part.pts);
          part.geo.dispose();
          part.mat.dispose();
        }
      }
      renderer.dispose();
    };
  }, [reduced]);

  return <View ref={hostRef} style={StyleSheet.absoluteFill} pointerEvents="none" />;
}

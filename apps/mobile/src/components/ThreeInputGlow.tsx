import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import * as THREE from 'three';

/**
 * The search bar's own little scene: a gold wireframe ring spinning behind the
 * ⌕ icon and a pink wireframe shard by the clear button, so the input reads as
 * live instead of a static box. Web-only — on native this renders an empty
 * layer and the bar keeps its flat look.
 */
export function ThreeInputGlow() {
  const hostRef = useRef<any>(null);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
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
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
    camera.position.z = 2.2;

    const gold = new THREE.MeshBasicMaterial({ color: 0xffd60a, wireframe: true, transparent: true, opacity: 0.42 });
    const pink = new THREE.MeshBasicMaterial({ color: 0xff2e7e, wireframe: true, transparent: true, opacity: 0.26 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(13, 3.2, 10, 28), gold);
    const shard = new THREE.Mesh(new THREE.IcosahedronGeometry(9, 0), pink);
    scene.add(ring, shard);

    // Sizes are plain pixels: the camera sits so one world unit is one pixel.
    const layout = () => {
      const w = host.clientWidth || window.innerWidth;
      const h = host.clientHeight || window.innerHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.position.z = h / 2 / Math.tan(THREE.MathUtils.degToRad(25));
      camera.updateProjectionMatrix();
      ring.position.set(-w / 2 + 30, 0, 0);
      shard.position.set(w / 2 - 30, 0, 0);
    };
    layout();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(layout) : null;
    if (ro) ro.observe(host);
    else window.addEventListener('resize', layout);

    const clock = new THREE.Clock();
    let raf = 0;
    const tick = () => {
      const t = clock.getElapsedTime();
      ring.rotation.y = t * 1.2;
      ring.rotation.x = 0.18 * Math.sin(t * 0.7);
      shard.rotation.x = t * 0.4;
      shard.rotation.y = t * 0.6;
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
      renderer.dispose();
      ring.geometry.dispose();
      shard.geometry.dispose();
      gold.dispose();
      pink.dispose();
    };
  }, []);

  return <View ref={hostRef} style={StyleSheet.absoluteFill} pointerEvents="none" />;
}

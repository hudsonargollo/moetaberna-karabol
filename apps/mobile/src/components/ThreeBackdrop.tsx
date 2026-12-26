import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import * as THREE from 'three';

/**
 * The picker's living backdrop: two Moe-palette wireframes — the gold knot in
 * front, a magenta shell drifting behind it — turning slowly and dim enough to
 * stay behind the form. Web-only; native renders nothing, and the deployed
 * product is the web export anyway. Pauses while the tab is hidden.
 */
export function ThreeBackdrop() {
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
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 0, 10);

    const group = new THREE.Group();
    scene.add(group);

    const goldMat = new THREE.MeshBasicMaterial({ color: 0xffd60a, wireframe: true, transparent: true, opacity: 0.13 });
    const pinkMat = new THREE.MeshBasicMaterial({ color: 0xff2e7e, wireframe: true, transparent: true, opacity: 0.09 });
    const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(2.3, 0.6, 140, 18), goldMat);
    const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(5.4, 1), pinkMat);
    shell.position.set(3.6, -1.8, -2);
    group.add(knot, shell);

    const resize = () => {
      const w = host.clientWidth || window.innerWidth;
      const h = host.clientHeight || window.innerHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    window.addEventListener('resize', resize);

    const clock = new THREE.Clock();
    let raf = 0;
    const tick = () => {
      const t = clock.getElapsedTime();
      knot.rotation.x = t * 0.13;
      knot.rotation.y = t * 0.19;
      shell.rotation.y = -t * 0.08;
      shell.rotation.z = t * 0.05;
      group.position.y = Math.sin(t * 0.35) * 0.4;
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
      window.removeEventListener('resize', resize);
      if (canvas.parentNode === host) host.removeChild(canvas);
      renderer.dispose();
      knot.geometry.dispose();
      shell.geometry.dispose();
      goldMat.dispose();
      pinkMat.dispose();
    };
  }, []);

  return <View ref={hostRef} style={StyleSheet.absoluteFill} pointerEvents="none" />;
}

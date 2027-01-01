import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import * as THREE from 'three';
import { useReducedMotion } from '../lib/motion';

/**
 * The little stage behind the owners on the search step: a warm spotlight and
 * three ribbons of sound that swell on a slow beat. One full-quad shader, so it
 * costs one draw call on a phone. Web-only; with reduced motion it draws a
 * single still frame, and without WebGL the couple simply stands on the room.
 */
const vertexShader = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const fragmentShader = `
precision mediump float;
varying vec2 vUv;
uniform float uTime;
uniform vec2 uSize; // CSS pixels

const vec3 AMBER = vec3(1.0, 0.72, 0.18);
const vec3 RED = vec3(0.86, 0.16, 0.14);
const vec3 CREAM = vec3(0.96, 0.92, 0.83);

// One ribbon: a thin bright core with a wide soft glow, quiet at both sides.
vec2 ribbon(float freq, float speed, float amp, float lift) {
  float x = vUv.x;
  float taper = pow(sin(x * 3.14159), 1.4);
  float y = lift
    + amp * taper * sin(x * freq + uTime * speed)
    + amp * 0.45 * taper * sin(x * freq * 2.3 - uTime * speed * 1.7);
  float d = abs(vUv.y - y) * uSize.y;
  return vec2(smoothstep(2.2, 0.2, d), exp(-d / 14.0)) * taper;
}

void main() {
  // 92 bpm: a soft kick that decays before the next one.
  float beat = exp(-4.0 * fract(uTime * 92.0 / 60.0));
  float swell = 0.8 + 0.35 * beat + 0.12 * sin(uTime * 0.7);

  vec3 col = vec3(0.0);
  float a = 0.0;

  // Spotlight falling from above onto the couple.
  float spread = mix(0.46, 0.16, vUv.y);
  float cone = smoothstep(spread, 0.0, abs(vUv.x - 0.5)) * smoothstep(1.0, 0.55, vUv.y);
  float halo = exp(-3.5 * length((vUv - vec2(0.5, 0.5)) * vec2(1.7, 1.25)) );
  float light = cone * 0.16 + halo * (0.42 + 0.1 * beat);
  col += AMBER * light;
  a += light;

  // Where their feet meet the floor.
  float pool = exp(-length((vUv - vec2(0.5, 0.035)) * vec2(3.4, 22.0)) * 1.6);
  col += AMBER * pool * 0.55;
  a += pool * 0.55;

  vec2 r1 = ribbon(9.0, 1.5, 0.085 * swell, 0.40);
  vec2 r2 = ribbon(13.0, -1.1, 0.065 * swell, 0.37);
  vec2 r3 = ribbon(6.5, 0.8, 0.11 * swell, 0.43);
  float w1 = r1.x * 0.9 + r1.y * 0.35;
  float w2 = r2.x * 0.75 + r2.y * 0.38;
  float w3 = r3.x * 0.35 + r3.y * 0.12;
  col += AMBER * w1 + RED * w2 + CREAM * w3;
  a += w1 + w2 + w3;

  // Nothing may end in a hard edge.
  float fade = smoothstep(0.0, 0.03, vUv.y) * smoothstep(1.0, 0.8, vUv.y);
  a = min(a, 1.0) * fade;
  gl_FragColor = vec4(min(col, vec3(1.0)) * fade, a); // premultiplied
}`;

export function ThreeStageWave() {
  const hostRef = useRef<any>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const host = hostRef.current;
    if (!host || typeof document === 'undefined') return;

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'low-power' });
    } catch {
      return;
    }
    host.appendChild(canvas);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));

    const scene = new THREE.Scene();
    const camera = new THREE.Camera();
    const geometry = new THREE.PlaneGeometry(2, 2);
    const material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { uTime: { value: 1.3 }, uSize: { value: new THREE.Vector2(1, 1) } },
      transparent: true,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    scene.add(new THREE.Mesh(geometry, material));

    const layout = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      material.uniforms.uSize.value.set(w, h);
      renderer.render(scene, camera);
    };
    layout();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(layout) : null;
    ro?.observe(host);

    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      material.uniforms.uTime.value = 1.3 + (now - start) / 1000;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    const onVisible = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(tick);
    };
    if (!reduced) {
      document.addEventListener('visibilitychange', onVisible);
      raf = requestAnimationFrame(tick);
    }

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisible);
      ro?.disconnect();
      if (canvas.parentNode === host) host.removeChild(canvas);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      // The screen comes and goes while typing: hand the context back at once.
      renderer.forceContextLoss();
    };
  }, [reduced]);

  return <View ref={hostRef} style={StyleSheet.absoluteFill} pointerEvents="none" />;
}

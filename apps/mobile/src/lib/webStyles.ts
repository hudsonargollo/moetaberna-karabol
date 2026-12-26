// The rust and stone materials on web. react-native-web has no background images,
// so views opt in with surface() and this stylesheet paints them. Native builds
// keep the flat token colors.
import { font } from '@karaokebo/shared';
import { grain, rock, rust, torn } from './textures';

/** Marks a View as a material: `<View {...surface('wall')}>`. */
export const surface = (name: 'wall' | 'steel' | 'poster') => ({ dataSet: { surface: name } }) as object;

export function installWebStyles() {
  const style = document.createElement('style');
  style.textContent = `
    html, body, #root { height: 100%; }
    body { font-synthesis-weight: none; }
    :where(:focus-visible) { outline: 2px solid #f2ac3a; outline-offset: 2px; }
    body::after { content: ''; position: fixed; inset: 0; z-index: 2147483000; pointer-events: none;
      background-image: ${grain}; opacity: 0.09; mix-blend-mode: overlay; }
    [data-surface="wall"] { background-image: linear-gradient(#100c0ad9, #100c0aeb), ${rock}; }
    [data-surface="steel"] { background-image: linear-gradient(#120c09d9, #120c09c7), ${rust}; box-shadow: 0 -2px 0 #8d5430; }
    [data-surface="poster"] { clip-path: ${torn}; filter: sepia(0.18) contrast(1.06); background-color: #e9dcbc; padding: 6px; box-sizing: border-box; }
  `;
  document.head.appendChild(style);
  const fonts = document.createElement('link');
  fonts.rel = 'stylesheet';
  fonts.href = font.googleFontsUrl;
  document.head.appendChild(fonts);
}

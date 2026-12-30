// The grunge details on web. react-native-web has no background images or clip
// paths, so views opt in with surface() and this stylesheet paints them. Native
// builds keep the flat token colors.
import { font } from '@karaokebo/shared';
import { karabol } from '../assets/karabol';
import { brush, cut, grain } from './textures';

/** Marks a View as a material: `<View {...surface('wall')}>`. */
export const surface = (name: 'wall' | 'bar' | 'cut' | 'title') => ({ dataSet: { surface: name } }) as object;

// Metro gives a web image as a string or as { uri }, depending on the bundler.
const asset = karabol.heroRoomBlur as unknown as string | { uri: string };
const room = typeof asset === 'string' ? asset : asset?.uri;

export function installWebStyles() {
  const style = document.createElement('style');
  style.textContent = `
    /* The page never moves or bounces: only the lists inside it scroll. */
    html, body { height: 100%; overflow: hidden; overscroll-behavior: none; }
    body { position: fixed; inset: 0; width: 100%; touch-action: pan-x pan-y; -webkit-tap-highlight-color: transparent; }
    #root { height: 100%; height: 100dvh; padding-top: env(safe-area-inset-top); box-sizing: border-box; background: #0c0a09; }
    /* Under 16px, iOS zooms into a field on focus and stays there. */
    @media (pointer: coarse) { input, textarea { font-size: 16px !important; } }
    body { font-synthesis-weight: none; }
    :where(:focus-visible) { outline: 2px solid #ffb81c; outline-offset: 2px; }
    body::after { content: ''; position: fixed; inset: 0; z-index: 2147483000; pointer-events: none;
      background-image: ${grain}; opacity: 0.09; mix-blend-mode: overlay; }
    [data-surface="wall"] { background: linear-gradient(rgba(12,10,9,0.82), rgba(12,10,9,0.92)), url("${room}") center/cover; }
    [data-surface="bar"] { background-color: rgba(12,10,9,0.95); }
    [data-surface="cut"] { clip-path: ${cut}; }
    /* The cut corner would clip an outside focus ring. */
    [data-surface="cut"]:focus-visible { outline: 3px solid #141110; outline-offset: -5px; }
    [data-surface="title"]::after { content: ''; display: block; width: 104px; height: 8px; margin-top: 4px; 
      background: ${brush} 0 0 / 100% 100% no-repeat; }
  `;
  document.head.appendChild(style);
  const fonts = document.createElement('link');
  fonts.rel = 'stylesheet';
  fonts.href = font.googleFontsUrl;
  document.head.appendChild(fonts);
}

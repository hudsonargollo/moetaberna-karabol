import type { AvatarEngine } from './contract';

// Null until the builder lands: sign-up then shows the photo step as before.
// With the builder: `export const loadAvatarEngine = () => import('./builder').then((m) => m.engine);`
export const loadAvatarEngine: (() => Promise<AvatarEngine>) | null = null;

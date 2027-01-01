import type { AvatarEngine } from './contract';

// The builder is its own chunk. Set this to null to go back to the photo step alone.
export const loadAvatarEngine: (() => Promise<AvatarEngine>) | null = () => import('./builder').then((m) => m.engine);

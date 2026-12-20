import { karabol } from '../assets/karabol';
import { colors } from '../theme';

export type CrewMember = {
  id: string;
  name: string;
  img: number;
  /** Tighter face crop for small avatars — falls back to `img` when absent. */
  head?: number;
  accent: string;
  line: string;
};

// Moe's Motte: three real Santa Cruz (Bolivia) rock 'n' roll characters. The
// bust framing of each render doubles as the avatar crop, so no separate
// `head` assets are needed.
export const CREW: CrewMember[] = [
  { id: 'riffa', name: 'RIFFA', img: karabol.riffaHero, accent: colors.gold, line: '¡Enciende el amplificador!' },
  { id: 'furia', name: 'FURIA', img: karabol.furiaHero, accent: colors.magenta, line: 'Tu voz manda esta noche.' },
  { id: 'turbo', name: 'TURBO', img: karabol.turboHero, accent: colors.cyan, line: 'El ritmo lo pongo yo.' },
];

export function crewById(id: string | null): CrewMember {
  return CREW.find((c) => c.id === id) ?? CREW[0];
}

export function crewAvatar(id: string | null): number {
  const c = crewById(id);
  return c.head ?? c.img;
}
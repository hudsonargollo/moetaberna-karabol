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

// Moe's Motte: the bar's real owners — Eliana and El Pirata, Santa Cruz
// rock 'n' roll. The bust framing of each render doubles as the avatar crop,
// so no separate `head` assets are needed.
export const CREW: CrewMember[] = [
  { id: 'eliana', name: 'ELIANA', img: karabol.elianaHero, accent: colors.magenta, line: 'Tu voz manda esta noche.' },
  { id: 'elpirata', name: 'EL PIRATA', img: karabol.elpirataHero, accent: colors.gold, line: '¡Enciende el amplificador!' },
];

export function crewById(id: string | null): CrewMember {
  return CREW.find((c) => c.id === id) ?? CREW[0];
}

export function crewAvatar(id: string | null): number {
  const c = crewById(id);
  return c.head ?? c.img;
}
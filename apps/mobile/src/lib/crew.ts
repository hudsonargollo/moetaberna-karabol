import { karabol } from '../assets/karabol';
import { colors } from '../theme';

export type CrewMember = {
  id: string;
  name: string;
  img: number;
  /** Tighter face crop for small avatars — falls back to `img` when absent. */
  head?: number;
  /** width ÷ height of `img`, so a figure-sized MascotBlock can reserve the right column. */
  aspect: number;
  accent: string;
  line: string;
};

// Moe's Motte: the bar's real owners — Eliana and El Pirata, Santa Cruz
// rock 'n' roll. Illustrated poses from the shared crew cutout set; the
// singing pose (index 1) doubles as the avatar crop.
export const CREW: CrewMember[] = [
  { id: 'eliana', name: 'ELIANA', img: karabol.crew.eliana[1], aspect: karabol.crewAspect.eliana[1], accent: colors.magenta, line: 'Tu voz manda esta noche.' },
  { id: 'elpirata', name: 'EL PIRATA', img: karabol.crew.elpirata[1], aspect: karabol.crewAspect.elpirata[1], accent: colors.gold, line: '¡Enciende el amplificador!' },
];

export function crewById(id: string | null): CrewMember {
  return CREW.find((c) => c.id === id) ?? CREW[0];
}

export function crewAvatar(id: string | null): number {
  const c = crewById(id);
  return c.head ?? c.img;
}

/**
 * Rotation used when the api's shared counter is unreachable (offline, or the
 * welcome step never got an answer). A counter persisted locally keeps
 * consecutive loads alternating instead of rolling dice; on native there is no
 * localStorage, so that case falls back to a coin flip.
 */
export function pickHost(): CrewMember {
  let n = 0;
  try {
    n = (parseInt(localStorage.getItem('moe.authHost') ?? '0', 10) || 0) + 1;
    localStorage.setItem('moe.authHost', String(n));
  } catch {
    n = 1 + Math.floor(Math.random() * CREW.length);
  }
  return CREW[(n - 1) % CREW.length];
}

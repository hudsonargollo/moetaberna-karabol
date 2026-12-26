import { karabol } from '../assets/karabol';
import { colors } from '../theme';

export type CrewMember = {
  id: string;
  name: string;
  img: number;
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

export type DuoPose = { img: number; aspect: number };

// Stepped on its own counter, so a pair shot changing does not shuffle who
// answers the door. Held for the whole page load: every duo spot in the app
// shows the same photo, and the next reload moves to the next one.
let duoPose: DuoPose | null = null;

export function pickDuo(): DuoPose {
  if (duoPose) return duoPose;
  const poses = karabol.crew.duo as number[];
  const aspects = karabol.crewAspect.duo;
  let n = 0;
  try {
    n = (parseInt(localStorage.getItem('moe.duoPose') ?? '0', 10) || 0) + 1;
    localStorage.setItem('moe.duoPose', String(n));
  } catch {
    n = 1 + Math.floor(Math.random() * poses.length);
  }
  const i = (n - 1) % poses.length;
  duoPose = { img: poses[i], aspect: aspects[i] };
  return duoPose;
}

// One host acting out the moment a screen is about. Indexes are zero-based into
// the crew arrays (index 15 is eliana-16 / elpirata-16).
const MOMENT_POSE = { yourTurn: 15, singing: 10, vote: 14, ranking: 18 } as const;
const momentHost: 'eliana' | 'elpirata' = Math.random() < 0.5 ? 'eliana' : 'elpirata';

export function momentPose(moment: keyof typeof MOMENT_POSE): DuoPose {
  const i = MOMENT_POSE[moment];
  return { img: (karabol.crew[momentHost] as number[])[i], aspect: karabol.crewAspect[momentHost][i] };
}

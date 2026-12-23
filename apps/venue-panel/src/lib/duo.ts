import duo01 from '../assets/crew/duo-01.webp';
import duo02 from '../assets/crew/duo-02.webp';
import duo03 from '../assets/crew/duo-03.webp';
import duo04 from '../assets/crew/duo-04.webp';
import duo05 from '../assets/crew/duo-05.webp';
import duo06 from '../assets/crew/duo-06.webp';
import duo07 from '../assets/crew/duo-07.webp';
import duo08 from '../assets/crew/duo-08.webp';
import heroRoomBlur from '../assets/hero-room-blur.webp';

// Eliana and El Pirata photographed together. The TV board keeps its two hosts
// standing at the edges of the stage; these pair shots are the rotating crew
// furniture elsewhere on the screen.
export const DUO_POSES = [duo01, duo02, duo03, duo04, duo05, duo06, duo07, duo08];

export const ROOM_BACKDROP = heroRoomBlur;

// Stepped once per page load and then held, so every pair figure on the screen
// is the same photo and the next reload moves to the next one.
let pose: string | null = null;

export function pickDuo(): string {
  if (pose) return pose;
  let n = 0;
  try {
    n = (parseInt(localStorage.getItem('moe.duoPose') ?? '0', 10) || 0) + 1;
    localStorage.setItem('moe.duoPose', String(n));
  } catch {
    n = 1 + Math.floor(Math.random() * DUO_POSES.length);
  }
  pose = DUO_POSES[(n - 1) % DUO_POSES.length];
  return pose;
}

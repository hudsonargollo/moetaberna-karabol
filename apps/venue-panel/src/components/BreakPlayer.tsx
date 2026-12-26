import { type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';

interface Props {
  title: string;
  artist: string;
  current: number;
  duration: number;
  /** The music video itself. YouTube requires the player to stay visible. */
  children: ReactNode;
}

function clockText(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// The mini-player docked under La Lista. It slides up when the music starts and
// back down when a singer takes the stage; wrap it in AnimatePresence.
export function BreakPlayer({ title, artist, current, duration, children }: Props) {
  const still = useReducedMotion();
  const progress = duration > 0 ? Math.min(1, current / duration) : 0;

  return (
    <motion.div
      className="board-dock"
      initial={{ height: 0 }}
      animate={{ height: 'auto' }}
      exit={{ height: 0 }}
      transition={{ duration: still ? 0 : 0.6, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <div className="brk-player">
        <div className="brk-cover">{children}</div>
        <div className="brk-track">{title}</div>
        <div className="brk-artist">{artist}</div>
        <div className="brk-progress">
          <i style={{ transform: `scaleX(${progress})` }} />
        </div>
        <div className="brk-times">
          <span>{clockText(current)}</span>
          <span>{duration > 0 ? clockText(duration) : ''}</span>
        </div>
      </div>
    </motion.div>
  );
}

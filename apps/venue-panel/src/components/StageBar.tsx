import { useEffect, useRef, type ReactNode } from 'react';
import './stage.css';

/** How fast the cards cross the screen, in rem a second (120px on a 1080p TV). */
const ROLL_SPEED = 5;

/**
 * Cards that come on from the right and leave on the left, then start over.
 * Moved frame by frame, so a queue change never makes them jump back.
 */
function Roll({ children }: { children: ReactNode }) {
  const laneRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let frame = 0;
    let last = 0;
    let x: number | null = null;
    const step = (now: number) => {
      const lane = laneRef.current;
      const track = trackRef.current;
      if (lane && track) {
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        x = x === null ? lane.clientWidth : x - (Math.min(now - last, 100) / 1000) * ROLL_SPEED * rem;
        if (x < -track.offsetWidth) x = lane.clientWidth;
        track.style.transform = `translate3d(${x}px, 0, 0)`;
      }
      last = now;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div className="stage-lane" ref={laneRef}>
      <div className="stage-track" ref={trackRef}>
        {children}
      </div>
    </div>
  );
}

interface Props {
  logo: string;
  /** What is on the screen now. */
  lead: ReactNode;
  /** Rolls along the rest of the bar; leave out to keep it empty. */
  roll?: ReactNode;
}

/**
 * The Moe TV bar: the only strip over the video, on top (CSS shows it only over a
 * video). Nothing sits along the bottom, where karaoke videos put their lyrics.
 */
export function StageBar({ logo, lead, roll }: Props) {
  return (
    <div className="board-brand-bar">
      <img src={logo} alt="MOE TABERNA" />
      <span className="stage-mark">MOE TV</span>
      <div className="stage-now">{lead}</div>
      {roll && <Roll>{roll}</Roll>}
    </div>
  );
}

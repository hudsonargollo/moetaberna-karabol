import { useEffect, useRef, type ReactNode } from 'react';

/** How long each screenful stays still, long enough to read it from a table. */
const HOLD_MS = 6000;

/** How tall the fade is that theme.css draws over the last row when the player is docked. */
function fadeHeight(box: HTMLElement): number {
  return parseFloat(getComputedStyle(box).paddingBottom) || 0;
}

/**
 * The TV's song list. Nobody touches a TV, so when the songs do not fit it turns
 * the page by itself: hold, move down to the first row not yet shown whole, hold,
 * and back to the top after the last one.
 */
export function AutoScrollRows({ children }: { children: ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Reads the DOM on every turn, so the 4 s queue poll never restarts the clock.
    const timer = setInterval(() => {
      const box = boxRef.current;
      if (!box) return;
      const end = box.scrollHeight - box.clientHeight;
      if (end <= 1) return;

      let top = 0;
      if (box.scrollTop < end - 2) {
        const boxTop = box.getBoundingClientRect().top - box.scrollTop;
        const visibleBottom = box.scrollTop + box.clientHeight - fadeHeight(box);
        const next = Array.from(box.children as HTMLCollectionOf<HTMLElement>)
          .map((row) => {
            const r = row.getBoundingClientRect();
            return { top: r.top - boxTop, bottom: r.bottom - boxTop };
          })
          .find((row) => row.bottom > visibleBottom + 1);
        // A row taller than the list itself still has to move on.
        top = next && next.top > box.scrollTop + 1 ? next.top : box.scrollTop + box.clientHeight;
      }

      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      box.scrollTo({ top, behavior: still ? 'auto' : 'smooth' });
    }, HOLD_MS);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="board-rows" ref={boxRef}>
      {children}
    </div>
  );
}

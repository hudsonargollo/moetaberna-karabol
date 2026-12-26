import { useEffect, useState, type MutableRefObject } from 'react';
import type { ScreenSliderItem } from './BreakScreen';
import { ScreenSlide } from './ScreenSlide';

interface Props {
  logo: string;
  items: ScreenSliderItem[];
  // Both live in the board, shared with the break screen's rotation.
  cursorRef: MutableRefObject<number>;
  shownOnceRef: MutableRefObject<Set<string>>;
}

// Top of the side column on a night without karaoke: the Moe mark over the
// bar's messages and posters. Each stays for its own seconds; a lone one takes
// turns with the house line.
export function OffAirBanner({ logo, items, cursorRef, shownOnceRef }: Props) {
  const [resting, setResting] = useState(false);
  const [beat, setBeat] = useState(0);
  const messages = items.filter((i) => !shownOnceRef.current.has(i.id));
  const message = messages.length > 1 || (messages.length === 1 && !resting)
    ? messages[cursorRef.current % messages.length]
    : null;
  const holdSeconds = message ? Math.max(3, message.durationSec) : 8;

  useEffect(() => {
    if (messages.length === 0) return;
    const timer = setTimeout(() => {
      if (message) {
        // A shown ONCE item leaves the list, so the cursor already points past it.
        if (message.scope === 'ONCE') shownOnceRef.current.add(message.id);
        else cursorRef.current += 1;
      }
      setResting(Boolean(message));
      setBeat((n) => n + 1);
    }, holdSeconds * 1000);
    return () => clearTimeout(timer);
  }, [beat, holdSeconds, messages.length === 0]);

  return (
    <section className="board-banner">
      <img src={logo} alt="MOE TABERNA" className="board-banner-logo" />
      <div key={message?.id ?? 'house'} className="board-banner-slide">
        {message ? <ScreenSlide item={message} /> : <p className="brk-message">Buena música, buena noche.</p>}
      </div>
    </section>
  );
}

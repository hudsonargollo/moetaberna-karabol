import { useEffect, useState, type MutableRefObject, type ReactNode } from 'react';
import { VOTE_OPTIONS, cleanSongTitle } from '@karaokebo/shared';
import { ScreenSlide } from './ScreenSlide';

// The break between singers: the vote, the invitation spot and the bar's
// messages and posters take turns on the stage, with the score under them while a ballot is open. The
// music and the QR sit under La Lista.

const VOTE_SECONDS = 12;
const NEXT_SECONDS = 8;
const INVITE_SECONDS = 15;
// The last stretch of a ballot always shows the vote.
const VOTE_LOCK_SECONDS = 10;

export interface ScreenSliderItem {
  id: string;
  kind: 'TEXT' | 'IMAGE' | 'CONCERT';
  text: string | null;
  imageUrl: string | null;
  eventDate?: string | null;
  durationSec: number;
  scope: 'PERSISTENT' | 'NIGHT' | 'ONCE';
}

interface Props {
  logo: string;
  items: ScreenSliderItem[];
  // Both live in the board so the rotation carries on from one break to the next.
  cursorRef: MutableRefObject<number>;
  shownOnceRef: MutableRefObject<Set<string>>;
  vote: {
    who: ReactNode;
    title: string;
    secondsLeft: number;
    distribution: number[];
    voteCount: number;
    averageVote: number | null;
    /** Set for a battle: the room picks a winner instead of rating. */
    sides?: string[];
  } | null;
  next: { who: ReactNode; title: string } | null;
  /** The muted invitation spot with the join QR. */
  invite: ReactNode;
}

export function BreakScreen(props: Props) {
  const { logo, items, cursorRef, shownOnceRef, vote, next, invite } = props;
  // vote/next, spot, vote/next, message.
  const [turn, setTurn] = useState(0);

  const messages = items.filter((i) => !shownOnceRef.current.has(i.id));
  const locked = Boolean(vote && vote.secondsLeft <= VOTE_LOCK_SECONDS);
  const message = messages.length > 0 && !locked && turn === 3 ? messages[cursorRef.current % messages.length] : null;
  const inviting = !locked && turn === 1;

  const holdSeconds = message
    ? Math.max(3, message.durationSec)
    : inviting
      ? INVITE_SECONDS
      : vote
        ? VOTE_SECONDS
        : NEXT_SECONDS;
  useEffect(() => {
    const timer = setTimeout(() => {
      if (message) {
        // A shown ONCE item leaves the list, so the cursor already points past it.
        if (message.scope === 'ONCE') shownOnceRef.current.add(message.id);
        else cursorRef.current += 1;
      }
      // With no message to show, the fourth turn is skipped.
      setTurn((n) => (n + 1) % (messages.length > 0 ? 4 : 2));
    }, holdSeconds * 1000);
    return () => clearTimeout(timer);
  }, [turn, holdSeconds, messages.length === 0]);

  const biggestBin = vote ? Math.max(1, ...vote.distribution) : 1;
  const sides = vote?.sides;

  return (
    <div className="brk">
      <header className="brk-head">
        <img src={logo} alt="MOE TABERNA" className="brk-logo" />
        <div className="brk-head-right">
          <span className="brk-kicker">Entre canción y canción</span>
          {vote && (
            <span className={`brk-clock${vote.secondsLeft <= VOTE_LOCK_SECONDS ? ' urgent' : ''}`}>
              {vote.secondsLeft}s
            </span>
          )}
        </div>
      </header>

      <section className="brk-stage">
        {inviting ? (
          <div key="invite" className="brk-slide brk-slide--invite">
            {invite}
          </div>
        ) : message ? (
          <div key={message.id} className="brk-slide brk-slide--message">
            <ScreenSlide item={message} />
          </div>
        ) : vote ? (
          <div key="vote" className="brk-slide">
            <h2 className="brk-title">{sides ? '⚔️ ¿Quién gana?' : 'Vota lo que acabas de oír'}</h2>
            <div className="brk-who">{vote.who}</div>
            <div className="brk-song">{cleanSongTitle(vote.title)}</div>
            <div className="brk-options">
              {(sides
                ? sides.map((name, i) => ({ value: i + 1, emoji: '🎤', label: name }))
                : [...VOTE_OPTIONS].reverse()
              ).map((option) => {
                const count = vote.distribution[option.value - 1] ?? 0;
                return (
                  <div className="brk-opt" key={option.value}>
                    <span className="brk-opt-emoji">{option.emoji}</span>
                    <span className="brk-opt-label">{option.label}</span>
                    <span className="brk-opt-bar">
                      <i style={{ width: `${Math.round((count / biggestBin) * 100)}%` }} />
                    </span>
                    <span className="brk-opt-count">{count}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : next ? (
          <div key="next" className="brk-slide">
            <h2 className="brk-title">A continuación</h2>
            <div className="brk-who">{next.who}</div>
            <div className="brk-song brk-song--big">{cleanSongTitle(next.title)}</div>
          </div>
        ) : null}
      </section>

      {vote && (
        <div className="brk-vote">
          <div>
            {!sides && (
              <strong className="brk-score">
                {vote.averageVote != null ? `★ ${vote.averageVote.toFixed(1)}` : '★ —'}
              </strong>
            )}
            <span className="brk-votes">
              {vote.voteCount} {vote.voteCount === 1 ? 'voto' : 'votos'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

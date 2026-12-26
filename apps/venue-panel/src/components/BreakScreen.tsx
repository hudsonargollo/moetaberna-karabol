import { useEffect, useState, type MutableRefObject, type ReactNode } from 'react';
import { VOTE_OPTIONS, cleanSongTitle } from '@karaokebo/shared';
import { API_URL } from '../lib/config';
import { showDateText } from '../lib/poster';

// The break between singers: the vote, the bar's messages and posters take
// turns on the stage, with the score under them while a ballot is open. The
// music and the QR sit under La Lista.
// On a night without karaoke the same screen is the billboard.

const VOTE_SECONDS = 12;
const NEXT_SECONDS = 8;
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
  /** Not a karaoke night: concert posters take the stage. */
  billboard?: boolean;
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
  } | null;
  next: { who: ReactNode; title: string } | null;
}

export function BreakScreen(props: Props) {
  const { billboard, logo, items, cursorRef, shownOnceRef, vote, next } = props;
  const [messageTurn, setMessageTurn] = useState(false);

  const messages = items.filter((i) => !shownOnceRef.current.has(i.id));
  const locked = Boolean(vote && vote.secondsLeft <= VOTE_LOCK_SECONDS);
  const hasBase = Boolean(vote || next);
  // With no song to go back to, a message still leaves after its seconds: the
  // next one follows, and a lone one takes turns with the house screen.
  const turn = hasBase ? messageTurn : messages.length > 1 || !messageTurn;
  const message = messages.length > 0 && !locked && turn ? messages[cursorRef.current % messages.length] : null;

  const holdSeconds = message ? Math.max(3, message.durationSec) : vote ? VOTE_SECONDS : NEXT_SECONDS;
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    if (messages.length === 0) return;
    const timer = setTimeout(() => {
      if (message) {
        // A shown ONCE item leaves the list, so the cursor already points past it.
        if (message.scope === 'ONCE') shownOnceRef.current.add(message.id);
        else cursorRef.current += 1;
      }
      setMessageTurn((on) => !on);
      setBeat((n) => n + 1);
    }, holdSeconds * 1000);
    return () => clearTimeout(timer);
  }, [beat, holdSeconds, messages.length === 0]);

  // The billboard's resting slide is the big logo: the header one steps aside.
  const bigLogo = Boolean(billboard && !message && !vote && !next);
  const biggestBin = vote ? Math.max(1, ...vote.distribution) : 1;

  return (
    <div className="brk">
      <header className="brk-head">
        <img
          src={logo}
          alt={bigLogo ? '' : 'MOE TABERNA'}
          aria-hidden={bigLogo}
          className="brk-logo"
          style={bigLogo ? { visibility: 'hidden' } : undefined}
        />
        <div className="brk-head-right">
          {!billboard && <span className="brk-kicker">Entre canción y canción</span>}
          {vote && (
            <span className={`brk-clock${vote.secondsLeft <= VOTE_LOCK_SECONDS ? ' urgent' : ''}`}>
              {vote.secondsLeft}s
            </span>
          )}
        </div>
      </header>

      <section className="brk-stage">
        {message ? (
          <div key={message.id} className="brk-slide brk-slide--message">
            {message.kind === 'CONCERT' ? (
              <div className="brk-concert">
                {/* Uploaded posters come as a path on the API. */}
                <img
                  src={message.imageUrl?.startsWith('/') ? `${API_URL}${message.imageUrl}` : (message.imageUrl ?? '')}
                  alt=""
                  className="brk-concert-art"
                />
                <div className="brk-concert-info">
                  <span className="brk-kicker">En vivo en Moe</span>
                  <strong>{message.text}</strong>
                  {message.eventDate && <span className="brk-concert-date">{showDateText(message.eventDate)}</span>}
                </div>
              </div>
            ) : message.kind === 'TEXT' ? (
              <p className="brk-message">{message.text}</p>
            ) : (
              <img src={message.imageUrl ?? ''} alt="" className="brk-poster" />
            )}
          </div>
        ) : vote ? (
          <div key="vote" className="brk-slide">
            <h2 className="brk-title">Vota lo que acabas de oír</h2>
            <div className="brk-who">{vote.who}</div>
            <div className="brk-song">{cleanSongTitle(vote.title)}</div>
            <div className="brk-options">
              {[...VOTE_OPTIONS].reverse().map((option) => {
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
        ) : billboard ? (
          <div key="house" className="brk-slide">
            <img src={logo} alt="MOE TABERNA" className="brk-house-logo" />
            <p className="brk-message">Buena música, buena noche.</p>
          </div>
        ) : null}
      </section>

      {vote && (
        <div className="brk-vote">
          <div>
            <strong className="brk-score">
              {vote.averageVote != null ? `★ ${vote.averageVote.toFixed(1)}` : '★ —'}
            </strong>
            <span className="brk-votes">
              {vote.voteCount} {vote.voteCount === 1 ? 'voto' : 'votos'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

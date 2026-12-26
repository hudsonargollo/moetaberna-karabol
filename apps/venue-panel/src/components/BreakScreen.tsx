import { useEffect, useState, type MutableRefObject, type ReactNode } from 'react';
import { VOTE_OPTIONS, cleanSongTitle } from '@karaokebo/shared';
import { API_URL } from '../lib/config';
import { showDateText } from '../lib/poster';

// The break between singers: the vote, the bar's messages and posters take
// turns on the left; the music video, score and QR stay put on the right.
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
  /** Not a karaoke night: posters big, the player in a corner. */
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
  track: { title: string; artist: string; current: number; duration: number } | null;
  /** The music video itself. YouTube requires the player to stay visible. */
  player: ReactNode;
  fallbackArt: string;
  qr: string;
}

function clockText(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function BreakScreen(props: Props) {
  const { billboard, logo, items, cursorRef, shownOnceRef, vote, next, track, player, fallbackArt, qr } = props;
  const [messageTurn, setMessageTurn] = useState(false);

  const messages = items.filter((i) => !shownOnceRef.current.has(i.id));
  const locked = Boolean(vote && vote.secondsLeft <= VOTE_LOCK_SECONDS);
  const hasBase = Boolean(vote || next);
  const message =
    messages.length > 0 && !locked && (messageTurn || !hasBase)
      ? messages[cursorRef.current % messages.length]
      : null;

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

  const biggestBin = vote ? Math.max(1, ...vote.distribution) : 1;
  const progress = track && track.duration > 0 ? Math.min(1, track.current / track.duration) : 0;

  return (
    <div className={`brk${billboard ? ' brk--billboard' : ''}`}>
      <header className="brk-head">
        <img src={logo} alt="MOE TABERNA" className="brk-logo" />
        <div className="brk-head-right">
          <span className="brk-kicker">{billboard ? 'Karaoke los miércoles y jueves' : 'Entre canción y canción'}</span>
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
            <img src={logo} alt="" className="brk-house-logo" />
            <p className="brk-message">Buena música, buena noche.</p>
          </div>
        ) : null}
      </section>

      <aside className="brk-side">
        <div className="brk-player">
          <div className="brk-cover">{player ?? <img src={fallbackArt} alt="" />}</div>
          {track && (
            <>
              <div className="brk-track">{track.title}</div>
              <div className="brk-artist">{track.artist}</div>
              <div className="brk-progress">
                <i style={{ transform: `scaleX(${progress})` }} />
              </div>
              <div className="brk-times">
                <span>{clockText(track.current)}</span>
                <span>{track.duration > 0 ? clockText(track.duration) : ''}</span>
              </div>
            </>
          )}
        </div>

        {vote && (
          <div className="brk-vote">
            <img src={qr} alt="QR para votar" className="brk-qr" />
            <div>
              <strong className="brk-score">
                {vote.averageVote != null ? `★ ${vote.averageVote.toFixed(1)}` : '★ —'}
              </strong>
              <span className="brk-votes">
                {vote.voteCount} {vote.voteCount === 1 ? 'voto' : 'votos'}
              </span>
              <span className="brk-scan">Escanea y vota</span>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

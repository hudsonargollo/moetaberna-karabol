import { useEffect, useRef, useState } from 'react';
import { api, type YoutubeResult } from '../lib/api';

export interface SongPick {
  youtubeVideoId: string;
  title: string;
}

const VIDEO_ID = /^[\w-]{11}$/;

/** A host pastes a link from the YouTube share sheet; accept any form of it. */
export function videoIdFromText(input: string): string | null {
  const raw = input.trim();
  if (VIDEO_ID.test(raw)) return raw;
  if (!raw.includes('you')) return null;
  try {
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`);
    if (url.hostname === 'youtu.be') {
      const id = url.pathname.slice(1, 12);
      return VIDEO_ID.test(id) ? id : null;
    }
    if (!/(^|\.)youtube(-nocookie)?\.com$/.test(url.hostname)) return null;
    const param = url.searchParams.get('v');
    if (param && VIDEO_ID.test(param)) return param;
    const path = url.pathname.match(/\/(?:embed|shorts|live|v)\/([\w-]{11})/);
    return path ? path[1] : null;
  } catch {
    return null;
  }
}

/**
 * YouTube search box for the staff queue editor. Typing looks through saved
 * songs; Enter or the button asks YouTube, which allows few searches a day.
 * Pasting a link skips the search and takes that video.
 */
export function SongSearch({
  onPick,
  placeholder = 'Busca la canción… o pega un enlace de YouTube',
  autoFocus = false,
}: {
  onPick: (pick: SongPick) => void;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<YoutubeResult[]>([]);
  const [status, setStatus] = useState<'idle' | 'searching' | 'empty' | 'error'>('idle');
  const seq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      seq.current += 1;
      setResults([]);
      setStatus('idle');
      return;
    }

    const pasted = videoIdFromText(q);
    if (pasted) {
      setResults([]);
      setStatus('idle');
      return;
    }

    const mine = ++seq.current;
    setStatus('searching');
    const timer = setTimeout(() => {
      api
        .suggestSongs(q)
        .then((list) => {
          if (mine !== seq.current) return;
          setResults(list ?? []);
          setStatus(list?.length ? 'idle' : 'empty');
        })
        .catch(() => {
          if (mine === seq.current) setStatus('error');
        });
    }, 350);

    return () => clearTimeout(timer);
  }, [query]);

  const pastedId = videoIdFromText(query.trim());

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pastedId) return onPick({ youtubeVideoId: pastedId, title: '' });
    const q = query.trim();
    if (q.length < 2) return;
    const mine = ++seq.current;
    setStatus('searching');
    api
      .searchSongs(q)
      .then((list) => {
        if (mine !== seq.current) return;
        setResults(list ?? []);
        setStatus(list?.length ? 'idle' : 'empty');
      })
      .catch(() => {
        if (mine === seq.current) setStatus('error');
      });
  }

  return (
    <div className="song-search">
      <form onSubmit={submit} className="field-row">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          autoFocus={autoFocus}
          style={{ flex: 1, minWidth: 200 }}
          aria-label="Buscar canción"
        />
        {pastedId && (
          <button type="button" className="btn" onClick={() => onPick({ youtubeVideoId: pastedId, title: '' })}>
            Usar este video
          </button>
        )}
        {!pastedId && query.trim().length >= 2 && <button className="btn">Buscar en YouTube</button>}
      </form>

      {status === 'searching' && <p className="empty-state">Buscando…</p>}
      {status === 'error' && <p className="msg-error" style={{ marginBottom: 0 }}>No se pudo buscar. Revisa el enlace o intenta con otro nombre.</p>}
      {status === 'empty' && <p className="empty-state">Sin resultados guardados. Toca «Buscar en YouTube».</p>}

      {results.length > 0 && (
        <ul className="song-results">
          {results.slice(0, 8).map((r) => (
            <li key={r.youtubeVideoId}>
              <button type="button" className="song-result" onClick={() => onPick({ youtubeVideoId: r.youtubeVideoId, title: r.title })}>
                {r.thumbnailUrl ? <img src={r.thumbnailUrl} alt="" loading="lazy" /> : <span className="song-thumb-empty">♪</span>}
                <span className="song-result-text">
                  <strong>{r.title}</strong>
                  <span>{r.channelTitle}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

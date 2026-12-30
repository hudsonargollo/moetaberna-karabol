import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, type NewTrack, type YoutubeResult } from '../lib/api';

/** A YouTube link, video or playlist, as opposed to words to search for. */
const isLink = (text: string) => /youtu\.?be|^(PL|OLAK5uy_)[\w-]{10,}$/.test(text);

/**
 * One box to add break music: write a song and press Enter, or paste a YouTube link
 * (a whole playlist comes in at once). `onAdd` resolves to whether it worked.
 */
export function MusicAdd({
  venueId,
  target,
  busy,
  onAdd,
}: {
  venueId: string;
  target: string;
  busy: boolean;
  onAdd: (track: NewTrack) => Promise<boolean>;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<YoutubeResult[]>([]);
  const [status, setStatus] = useState<'idle' | 'searching' | 'empty' | 'error'>('idle');
  const seq = useRef(0);
  const text = query.trim();
  const link = isLink(text);

  // Words changed: what was found no longer answers them.
  useEffect(() => {
    seq.current += 1;
    setResults([]);
    setStatus('idle');
  }, [venueId, text]);

  // Asked for, never while typing: YouTube allows few searches a day.
  function search() {
    const mine = ++seq.current;
    setStatus('searching');
    api
      .searchMusic(venueId, text)
      .then((list) => {
        if (mine !== seq.current) return;
        setResults(list ?? []);
        setStatus(list?.length ? 'idle' : 'empty');
      })
      .catch(() => {
        if (mine === seq.current) setStatus('error');
      });
  }

  async function add(track: NewTrack) {
    if (await onAdd(track)) setQuery('');
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (link) {
      if (!busy) void add({ link: text });
    } else if (text.length >= 2) search();
  }

  return (
    <div className="song-search">
      <form onSubmit={submit} className="field-row">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Busca una canción… o pega un enlace o playlist de YouTube"
          style={{ flex: 1, minWidth: 200 }}
          aria-label={`Añadir música ${target}`}
        />
        {link && (
          <button className="btn" disabled={busy}>
            {busy ? 'Añadiendo…' : `Añadir ${target}`}
          </button>
        )}
        {!link && text.length >= 2 && <button className="btn">Buscar en YouTube</button>}
      </form>

      {status === 'searching' && <p className="empty-state">Buscando…</p>}
      {status === 'error' && <p className="msg-error">No se pudo buscar. Intenta de nuevo o pega un enlace.</p>}
      {status === 'empty' && <p className="empty-state">Sin resultados. Prueba con otro nombre o pega un enlace.</p>}

      {results.length > 0 && (
        <ul className="song-results">
          {results.slice(0, 8).map((r) => (
            <li key={r.youtubeVideoId}>
              <button
                type="button"
                className="song-result"
                disabled={busy}
                onClick={() => add({ youtubeVideoId: r.youtubeVideoId, title: r.title, artist: r.channelTitle })}
              >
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

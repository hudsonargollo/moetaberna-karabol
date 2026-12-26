import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { MotionConfig, motion } from 'motion/react';
import { ChevronDown, ChevronUp, Play, SkipForward, X } from 'lucide-react';
import { api, type MusicOverview, type PlaylistDetail, type PlaylistTrack } from '../lib/api';
import { ConfirmButton } from '../components/ConfirmButton';
import { MusicAdd } from '../components/MusicAdd';

// Monday first, as the bar reads its week. Values are JS weekdays (0 = Sunday).
const WEEK: [number, string][] = [
  [1, 'Lunes'],
  [2, 'Martes'],
  [3, 'Miércoles'],
  [4, 'Jueves'],
  [5, 'Viernes'],
  [6, 'Sábado'],
  [0, 'Domingo'],
];
const POLL_MS = 5000;

const songs = (n: number) => `${n} ${n === 1 ? 'canción' : 'canciones'}`;

/**
 * What the TV plays between singers: the lineup (what is on now), the saved
 * playlists, and which of them each weekday starts with. The track list shows
 * the lineup, or the saved playlist being edited.
 */
export function MusicPage({ venueId }: { venueId: string }) {
  const [data, setData] = useState<MusicOverview | null>(null);
  const [editing, setEditing] = useState<PlaylistDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [newName, setNewName] = useState('');
  const editingId = useRef<string | null>(null);
  editingId.current = editing?.id ?? null;

  const load = useCallback(async () => {
    const id = editingId.current;
    const [overview, list] = await Promise.all([
      api.musicOverview(venueId),
      id ? api.getPlaylist(venueId, id) : Promise.resolve(null),
    ]);
    setData(overview);
    // Staff may have closed or switched playlists while this was in flight.
    if (list && editingId.current === list.id) setEditing(list);
  }, [venueId]);

  // The TV moves through the lineup by itself, so keep "Actual" honest.
  useEffect(() => {
    const refresh = () => void load().catch(() => {});
    void load().catch((e) => setError(e instanceof Error ? e.message : 'No se pudo cargar'));
    const timer = window.setInterval(refresh, POLL_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /** Runs one change, then reloads. Returns whether it worked. */
  async function run(action: () => Promise<unknown>, done = ''): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await action();
      if (done) setNotice(done);
      await load();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function edit(id: string) {
    setError(null);
    try {
      setEditing(await api.getPlaylist(venueId, id));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo abrir');
    }
  }

  const listId = editing?.id ?? 'lineup';
  const tracks: PlaylistTrack[] = editing ? editing.tracks : (data?.lineup.tracks ?? []);
  const currentId = editing ? null : (data?.lineup.currentTrackId ?? null);

  function move(index: number, by: -1 | 1) {
    const order = tracks.map((t) => t.id);
    [order[index], order[index + by]] = [order[index + by], order[index]];
    void run(() => api.orderTracks(venueId, listId, order));
  }

  function skip() {
    const at = tracks.findIndex((t) => t.id === currentId);
    const next = tracks[(at + 1) % tracks.length];
    void run(() => api.playTrack(venueId, next.id));
  }

  async function saveLineup(e: FormEvent) {
    e.preventDefault();
    const name = saveName.trim();
    if (!name) return;
    if (await run(() => api.createPlaylist(venueId, name, true), `Playlist «${name}» guardada`)) setSaveName('');
  }

  async function createEmpty(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    let id = '';
    if (await run(async () => ({ id } = await api.createPlaylist(venueId, name)))) {
      setNewName('');
      await edit(id);
    }
  }

  async function rename(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get('name') ?? '').trim();
    if (editing && name) await run(() => api.renamePlaylist(venueId, editing.id, name), 'Nombre guardado');
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Música</h1>
          <p className="page-sub">
            Lo que suena en la TV entre un cantante y otro. Cada intervalo sigue donde quedó el anterior.
          </p>
        </div>
      </div>

      {error && <p className="msg-error" role="alert">{error}</p>}

      <div className="music-grid">
        <section className="card music-list" aria-labelledby="music-list-title">
          <div className="music-list-head">
            <h2 id="music-list-title">{editing ? `Editando «${editing.name}»` : 'La cola'}</h2>
            {editing ? (
              <button className="btn" onClick={() => setEditing(null)}>Volver a la cola</button>
            ) : (
              tracks.length > 1 && (
                <button className="btn btn-ghost" onClick={skip} disabled={busy}>
                  <SkipForward aria-hidden="true" /> Siguiente
                </button>
              )
            )}
          </div>

          {editing && (
            <form key={editing.id} className="field-row music-name" onSubmit={rename}>
              <input name="name" defaultValue={editing.name} maxLength={60} aria-label="Nombre de la playlist" />
              <button className="btn btn-ghost" disabled={busy}>Cambiar nombre</button>
            </form>
          )}

          <MusicAdd
            venueId={venueId}
            busy={busy}
            target={editing ? 'a la playlist' : 'a la cola'}
            onAdd={(track) =>
              run(async () => {
                const { added } = await api.addTrack(venueId, listId, track);
                setNotice(added === 1 ? 'Canción añadida' : `${songs(added)} añadidas`);
              })
            }
          />

          {!data && !error && <p className="empty-state">Cargando…</p>}
          {data && tracks.length === 0 && (
            <p className="empty-state">
              {editing
                ? 'Esta playlist está vacía. Busca una canción o pega el enlace de una playlist de YouTube.'
                : 'La cola está vacía: en los intervalos la TV elige la música sola. Añade canciones o carga una playlist.'}
            </p>
          )}

          <MotionConfig reducedMotion="user">
            <ol className="music-tracks">
              {tracks.map((t, i) => (
                <motion.li
                  key={t.id}
                  layout="position"
                  transition={{ duration: 0.22 }}
                  className={t.id === currentId ? 'is-current' : ''}
                >
                  <img src={`https://i.ytimg.com/vi/${t.youtubeVideoId}/mqdefault.jpg`} alt="" loading="lazy" />
                  <span className="music-text">
                    <strong>{t.title}</strong>
                    <span>
                      {t.id === currentId && <span className="pill gold">Actual</span>}
                      {t.artist}
                    </span>
                  </span>
                  <span className="music-actions">
                    {!editing && t.id !== currentId && (
                      <button
                        className="icon-btn"
                        onClick={() => run(() => api.playTrack(venueId, t.id))}
                        disabled={busy}
                        aria-label={`Poner ahora: ${t.title}`}
                        title="Poner ahora"
                      >
                        <Play aria-hidden="true" />
                      </button>
                    )}
                    <button
                      className="icon-btn"
                      onClick={() => move(i, -1)}
                      disabled={busy || i === 0}
                      aria-label={`Subir: ${t.title}`}
                      title="Subir"
                    >
                      <ChevronUp aria-hidden="true" />
                    </button>
                    <button
                      className="icon-btn"
                      onClick={() => move(i, 1)}
                      disabled={busy || i === tracks.length - 1}
                      aria-label={`Bajar: ${t.title}`}
                      title="Bajar"
                    >
                      <ChevronDown aria-hidden="true" />
                    </button>
                    <ConfirmButton
                      className="icon-btn"
                      label={`Quitar: ${t.title}`}
                      confirmLabel="¿Quitar?"
                      disabled={busy}
                      onConfirm={() => run(() => api.removeTrack(venueId, listId, t.id))}
                    >
                      <X aria-hidden="true" />
                    </ConfirmButton>
                  </span>
                </motion.li>
              ))}
            </ol>
          </MotionConfig>

          {!editing && tracks.length > 0 && (
            <form className="field-row music-name" onSubmit={saveLineup}>
              <input
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                maxLength={60}
                placeholder="Nombre, ej. «Viernes rock»"
                aria-label="Nombre para guardar la cola como playlist"
              />
              <button className="btn btn-ghost" disabled={busy || !saveName.trim()}>Guardar como playlist</button>
            </form>
          )}
        </section>

        <div className="music-side">
          <section className="card" aria-labelledby="music-saved-title">
            <h2 id="music-saved-title">Playlists guardadas</h2>
            {data && data.playlists.length === 0 && <p className="empty-state">Todavía no hay ninguna.</p>}
            <ul className="music-saved">
              {data?.playlists.map((p) => (
                <li key={p.id}>
                  <span className="music-text">
                    <strong>{p.name}</strong>
                    <span>{songs(p.trackCount)}</span>
                  </span>
                  <span className="music-actions">
                    <ConfirmButton
                      className="btn"
                      label={`Poner «${p.name}» en la cola`}
                      confirmLabel="¿Reemplazar la cola?"
                      disabled={busy || p.trackCount === 0}
                      onConfirm={() => {
                        setEditing(null);
                        void run(() => api.loadPlaylist(venueId, p.id), `«${p.name}» está en la cola`);
                      }}
                    >
                      Poner
                    </ConfirmButton>
                    <button className="btn btn-ghost" onClick={() => edit(p.id)}>Editar</button>
                    <ConfirmButton
                      className="icon-btn"
                      label={`Borrar la playlist «${p.name}»`}
                      confirmLabel="¿Borrar?"
                      disabled={busy}
                      onConfirm={() => {
                        if (editing?.id === p.id) {
                          editingId.current = null;
                          setEditing(null);
                        }
                        void run(() => api.deletePlaylist(venueId, p.id), 'Playlist borrada');
                      }}
                    >
                      <X aria-hidden="true" />
                    </ConfirmButton>
                  </span>
                </li>
              ))}
            </ul>
            <form className="field-row music-name" onSubmit={createEmpty}>
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={60}
                placeholder="Nueva playlist"
                aria-label="Nombre de la nueva playlist"
              />
              <button className="btn btn-ghost" disabled={busy || !newName.trim()}>Crear</button>
            </form>
          </section>

          <section className="card" aria-labelledby="music-week-title">
            <h2 id="music-week-title">Qué playlist cada día</h2>
            <p className="page-sub">
              El primer intervalo del día carga la elegida en la cola. La noche termina a las 6 de la mañana.
            </p>
            <div className="music-week">
              {WEEK.map(([day, label]) => (
                <label key={day}>
                  {label}
                  <select
                    aria-label={label}
                    value={data?.days[day] ?? ''}
                    disabled={busy || !data}
                    onChange={(e) => run(() => api.setPlaylistDay(venueId, day, e.target.value), `${label} guardado`)}
                  >
                    <option value="">Sigue la cola</option>
                    {data?.playlists.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </section>
        </div>
      </div>

      <div role="status">{notice && <p className="msg-success toast">{notice}</p>}</div>
    </div>
  );
}

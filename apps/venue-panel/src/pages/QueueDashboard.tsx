import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  ArrowLeftRight, Check, ChevronDown, ChevronUp, GripVertical, Mic, Pencil, Play, Plus,
  RefreshCw, SkipForward, Swords, Trash2, Users,
} from 'lucide-react';
import { SocketEvent, MIN_VOTERS_FOR_REWARD, VOTE_OPTIONS, type VoteTally } from '@karaokebo/shared';
import { api, type BallotEntry, type ManagedEntry, type ManagedSinger, type ManagedTable } from '../lib/api';
import { NightCode } from '../components/NightCode';
import { useNightCode } from '../lib/useNightCode';
import { TonightCard } from '../components/TonightCard';
import { getSocket } from '../lib/socket';
import { SongSearch } from '../components/SongSearch';
import { Drawer } from '../components/Drawer';
import { ConfirmButton } from '../components/ConfirmButton';

type Mode = 'SOLO' | 'DUO' | 'BATTLE';

const MODES: { value: Mode; label: string }[] = [
  { value: 'SOLO', label: 'Solo' },
  { value: 'DUO', label: 'Dúo' },
  { value: 'BATTLE', label: 'Battle' },
];

const POLL_MS = 6000;

function moveId(ids: string[], id: string, to: number): string[] {
  const from = ids.indexOf(id);
  if (from === -1) return ids;
  const next = ids.slice();
  next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, id);
  return next;
}

function label(entry: { tableLabel?: string; table?: { label: string } | null }) {
  return entry.tableLabel || entry.table?.label || 'Mesa sin nombre';
}

/**
 * 3.2 Live Queue Dashboard — the host's copy of La Lista. Patrons queue from
 * their phones; everything the bar needs to fix on the night happens here:
 * add a walk-up song, correct a title or swap a dead video, drag the running
 * order, move a song to another table or singer, and pull one out.
 *
 * Reordering is optimistic: the row follows the finger immediately and the
 * full order is posted on drop. `position` in Postgres is what the TV board and
 * the app sort by, and the api rewrites the Redis rotation from it, so the drag
 * changes who actually goes on stage next — not just what this screen shows.
 */
export function QueueDashboard({ venueId, token }: { venueId: string; token: string }) {
  const nightCode = useNightCode(venueId);
  const [entries, setEntries] = useState<ManagedEntry[]>([]);
  const [tables, setTables] = useState<ManagedTable[]>([]);
  const [singers, setSingers] = useState<ManagedSinger[]>([]);
  // The performance the room is scoring right now — the one that just finished.
  const [ballot, setBallot] = useState<{ entry: BallotEntry; tally: VoteTally | null } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [openRow, setOpenRow] = useState<{ mode: 'edit' | 'assign'; id: string } | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [order, setOrder] = useState<string[]>([]);

  const listRef = useRef<HTMLDivElement>(null);
  const noticeTimer = useRef<number | null>(null);
  // Which performance the running tally belongs to, so a late VOTE_UPDATE for the
  // song before this one cannot repaint the open ballot.
  const ballotRef = useRef<string | null>(null);
  // What a drag started from, and where the row last previewed. Both are refs on
  // purpose: a fast flick fires the last pointermove and the pointerup in the same
  // task, so the `order` captured in this render's closure is still one slot behind
  // and the drop lands short of where the host lifted their finger.
  const dragStart = useRef<string[]>([]);
  const dragPreview = useRef<number | null>(null);
  const dragLastY = useRef<number | null>(null);
  const dragging = useRef(false);

  const flash = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 2600);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await api.manageQueue(venueId);
      setEntries(data.entries);
      setTables(data.tables);
      setSingers(data.singers);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo leer la lista');
    }
  }, [venueId]);

  const refreshBallot = useCallback(async () => {
    try {
      const data = await api.openBallot(venueId);
      ballotRef.current = data.entry?.id ?? null;
      setBallot(data.entry ? { entry: data.entry, tally: data.tally } : null);
    } catch {
      /* the card simply keeps whatever it last read */
    }
  }, [venueId]);

  useEffect(() => {
    refresh();
    refreshBallot();

    const socket = getSocket(token);
    socket.emit(SocketEvent.QUEUE_JOIN, venueId);
    const onState = () => {
      refresh();
      refreshBallot();
    };
    const onPlaying = (entry: ManagedEntry) => {
      refresh();
      refreshBallot();
      if (entry?.id) setOpenRow((cur) => (cur?.mode === 'assign' && cur.id === entry.id ? null : cur));
    };
    const onVote = (payload: { queueEntryId: string; tally: VoteTally }) => {
      if (payload.queueEntryId !== ballotRef.current) return;
      setBallot((cur) => (cur ? { ...cur, tally: payload.tally } : cur));
    };
    socket.on(SocketEvent.QUEUE_STATE, onState);
    socket.on(SocketEvent.QUEUE_SKIP, onState);
    socket.on(SocketEvent.NOW_PLAYING, onPlaying);
    socket.on(SocketEvent.VOTE_OPEN, onState);
    socket.on(SocketEvent.VOTE_FINAL, onState);
    socket.on(SocketEvent.VOTE_UPDATE, onVote);
    // The socket outlives this tab, so read its state rather than wait for a
    // 'connect' that already happened.
    setLive(socket.connected);
    socket.on('connect', () => setLive(true));
    socket.on('disconnect', () => setLive(false));

    const timer = window.setInterval(() => {
      refresh();
      refreshBallot();
    }, POLL_MS);
    return () => {
      socket.emit(SocketEvent.QUEUE_LEAVE, venueId);
      socket.off(SocketEvent.QUEUE_STATE, onState);
      socket.off(SocketEvent.QUEUE_SKIP, onState);
      socket.off(SocketEvent.NOW_PLAYING, onPlaying);
      socket.off(SocketEvent.VOTE_OPEN, onState);
      socket.off(SocketEvent.VOTE_FINAL, onState);
      socket.off(SocketEvent.VOTE_UPDATE, onVote);
      socket.off('connect');
      socket.off('disconnect');
      window.clearInterval(timer);
      if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    };
  }, [venueId, token, refresh, refreshBallot, flash]);

  // The host decides whether to let the window run out; that needs a real clock.
  useEffect(() => {
    if (!ballot?.entry.votingClosesAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [ballot?.entry.votingClosesAt]);

  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);
  const pendingIds = useMemo(
    () =>
      entries
        .filter((e) => e.status === 'PENDING')
        .sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt))
        .map((e) => e.id),
    [entries],
  );
  const playing = useMemo(() => entries.find((e) => e.status === 'PLAYING') ?? null, [entries]);

  // Keep the on-screen order glued to the server, except while a drag is in flight.
  useEffect(() => {
    if (!dragId) setOrder(pendingIds);
  }, [pendingIds, dragId]);

  const rows = order.map((id) => byId.get(id)).filter((e): e is ManagedEntry => Boolean(e));

  async function run(key: string, action: () => Promise<unknown>, message?: string) {
    setBusy(key);
    try {
      await action();
      if (message) flash(message);
      await refresh();
      return true;
    } catch (err) {
      // Refresh first: a successful read clears `error`, and the reason the save
      // failed is exactly what the host needs to see on screen.
      await refresh();
      setError(err instanceof Error ? err.message : 'No se pudo guardar el cambio');
      return false;
    } finally {
      setBusy(null);
    }
  }

  function commitOrder(next: string[], silent = false) {
    setOrder(next);
    return run(
      'reorder',
      () => api.reorderQueue(venueId, next),
      silent ? undefined : 'Orden guardado — el escenario sigue esta lista',
    );
  }

  function nudge(id: string, delta: number) {
    const at = order.indexOf(id);
    const to = at + delta;
    if (at === -1 || to < 0 || to >= order.length) return;
    commitOrder(moveId(order, id, to), true);
  }

  // --- drag and drop (pointer events: mouse, pen and touch alike) ---

  /** Which slot the pointer at `y` sits over, measured from the rows as they are now. */
  function slotAt(y: number) {
    const nodes = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-row]') ?? []);
    if (!nodes.length) return -1;
    // offsetTop ignores the transform of a row still animating into place, so the
    // drag never chases its own animation.
    const top = listRef.current!.getBoundingClientRect().top;
    for (let i = 0; i < nodes.length; i++) {
      if (y < top + nodes[i].offsetTop + nodes[i].offsetHeight / 2) return i;
    }
    return nodes.length - 1;
  }

  function gripDown(e: React.PointerEvent, id: string) {
    if (e.button !== undefined && e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    dragging.current = true;
    dragStart.current = [...order];
    dragPreview.current = order.indexOf(id);
    dragLastY.current = e.clientY;
    setDragId(id);
    setError(null);
  }

  function listMove(e: React.PointerEvent) {
    if (!dragging.current || !dragId) return;
    dragLastY.current = e.clientY;
    const to = slotAt(e.clientY);
    if (to === -1 || to === dragPreview.current) return;
    dragPreview.current = to;
    const base = dragStart.current.length ? dragStart.current : order;
    setOrder(moveId(base, dragId, to));
  }

  /**
   * Commits the drag. The release coordinate wins over the last preview: Chrome
   * coalesces pointermove events, so on a fast flick the preview still on screen
   * when the finger lifts can be a slot short of where the host meant it to land.
   */
  function finishDrag(clientY?: number) {
    if (!dragging.current || !dragId) return;
    dragging.current = false;
    const dropped = dragId;
    // Prefer the release coordinate; fall back to the last position the pointer was
    // actually seen at, which is what a cancelled gesture (lost capture, scroll
    // takeover) leaves us with. Neither may be the slot the preview last painted.
    const y = typeof clientY === 'number' ? clientY : dragLastY.current ?? undefined;
    let to = dragPreview.current ?? -1;
    if (typeof y === 'number') {
      const at = slotAt(y);
      if (at !== -1) to = at;
    }
    const base = dragStart.current.length ? dragStart.current : order;
    const next = to === -1 ? order : moveId(base, dropped, to);
    dragStart.current = [];
    dragPreview.current = null;
    dragLastY.current = null;
    setDragId(null);
    void commitOrder(next, !next.includes(dropped));
  }

  // Listening on the window, not on the list: the pointer can leave the list's box
  // mid-drag, and ending the drag there used to freeze it a slot early. Capture on
  // the grip guarantees the up event arrives; if a browser doesn't support capture,
  // the window still hears it.
  useEffect(() => {
    if (!dragId) return;
    const up = (e: PointerEvent) => finishDrag(e.clientY);
    const cancel = () => finishDrag();
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
    // finishDrag reads refs and the current render's dragId, never the preview state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragId]);

  const singerOptions = singers.map((s) => s.displayName);

  const ballotTally = ballot?.tally ?? null;
  const ballotBinMax = ballotTally ? Math.max(1, ...ballotTally.distribution) : 1;
  // A battle is a pick between two singers: vote 1 is who asked, 2 the rival.
  const ballotSides =
    ballot?.entry.mode === 'BATTLE' && ballot.entry.partnerName
      ? [ballot.entry.requestedBy?.displayName || ballot.entry.guestName || 'Cantante', ballot.entry.partnerName]
      : null;
  const ballotSeconds = ballot?.entry.votingClosesAt
    ? Math.max(0, Math.round((new Date(ballot.entry.votingClosesAt).getTime() - now) / 1000))
    : 0;

  return (
    <MotionConfig reducedMotion="user">
    <div className="page">
      <div className="queue-head">
        <div>
          <h1>La Lista</h1>
          <p className="queue-sub">
            <span className={`live-dot ${live ? 'on' : ''}`}>{live ? 'en vivo' : 'sin conexión'}</span>
          </p>
        </div>
        <div className="field-row">
          <button className="btn btn-ghost" onClick={refresh} disabled={busy === 'refresh'}>
            <RefreshCw aria-hidden="true" /> Actualizar
          </button>
          <button className="btn" onClick={() => setShowAdd(true)}>
            <Plus aria-hidden="true" /> Añadir canción
          </button>
        </div>
      </div>

      <NightCode code={nightCode} />

      <TonightCard venueId={venueId} waiting={entries.filter((e) => e.status === 'PENDING').length} />

      {error && !showAdd && <p className="msg-error" role="alert">{error}</p>}
      <div role="status">{notice && <p className="msg-success toast">{notice}</p>}</div>

      <datalist id="moe-singers">
        {singerOptions.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {showAdd && (
        <Drawer title="Añadir a la lista" onClose={() => setShowAdd(false)}>
          {error && <p className="msg-error" role="alert">{error}</p>}
          <AddSongCard
            venueId={venueId}
            tables={tables}
            busy={busy === 'add'}
            onAdded={() => {
              setShowAdd(false);
              flash('Canción añadida a la lista');
            }}
            run={(fn) => run('add', fn)}
          />
        </Drawer>
      )}

      <div className="queue-grid">
      <div className="queue-stage">
      <div className={`card ${playing ? 'is-live' : ''}`}>
        <h2>Sonando ahora</h2>
        {playing ? (
          <div className="queue-playing">
            <div className="queue-playing-main">
              <p className="queue-playing-title">{playing.title}</p>
              <p className="queue-playing-meta">
                <Mic aria-hidden="true" /> {playing.singerName || 'Cantante'} · {label(playing)} ·{' '}
                {MODES.find((m) => m.value === playing.mode)?.label ?? 'Solo'}
              </p>
            </div>
            <div className="stage-actions">
              <button className="btn btn-main" disabled={busy !== null} onClick={() => run('complete', () => api.completeSong(venueId, playing.id), 'Completada — la sala tiene 60s para votar')}>
                <Check aria-hidden="true" /> Completar
              </button>
              <ConfirmButton
                key={playing.id}
                className="btn btn-ghost"
                label="Saltar la canción que suena"
                confirmLabel="¿Saltar?"
                disabled={busy !== null}
                onConfirm={() => run('skip', () => api.skipSong(venueId, playing.id), 'Saltada')}
              >
                <SkipForward aria-hidden="true" /> Saltar
              </ConfirmButton>
              <button
                className="btn btn-ghost"
                aria-expanded={openRow?.id === playing.id}
                onClick={() => setOpenRow(openRow?.id === playing.id ? null : { mode: 'edit', id: playing.id })}
              >
                <Pencil aria-hidden="true" /> Corregir
              </button>
            </div>
          </div>
        ) : (
          <div className="queue-idle">
            <p className="empty-state">
              {ballot
                ? 'Escenario en pausa: la sala está votando lo que acaba de sonar.'
                : 'Nadie en el escenario. El botón arranca la lista con la canción que esté arriba.'}
            </p>
            <button className="btn" onClick={() => run('advance', () => api.advanceQueue(venueId), '¡Que suba el siguiente!')}>
              <Play aria-hidden="true" /> Seguir con la lista
            </button>
          </div>
        )}
        {playing && openRow?.id === playing.id && openRow.mode === 'edit' && (
          <EditSongForm
            key={playing.id}
            entry={playing}
            busy={busy === `edit:${playing.id}`}
            onCancel={() => setOpenRow(null)}
            onSave={(payload) =>
              run(`edit:${playing.id}`, () => api.editSong(venueId, playing.id, payload), 'Canción actualizada').then((ok) => {
                if (ok) setOpenRow(null);
              })
            }
          />
        )}
      </div>

      {ballot && (
        <div className="card">
          <h2>Papeleta abierta</h2>
          <div className="ballot-head">
            <div className="queue-playing-main">
              <p className="queue-playing-title">{ballot.entry.title}</p>
              <p className="queue-playing-meta">
                <Mic aria-hidden="true" /> {ballotSides?.join(' vs ') ?? (ballot.entry.requestedBy?.displayName || ballot.entry.guestName || 'Cantante')} · {label(ballot.entry)}
              </p>
            </div>
            <span className={`ballot-clock ${ballotSeconds <= 10 ? 'urgent' : ''}`}>{ballotSeconds}s</span>
            <span className="score-num">
              {ballotSides ? '⚔️' : ballotTally?.averageVote != null ? `★ ${ballotTally.averageVote.toFixed(1)}` : '★ —'}
              <small style={{ marginLeft: 8, opacity: 0.6 }}>
                {ballotTally?.voteCount ?? 0} {ballotTally?.voteCount === 1 ? 'voto' : 'votos'}
              </small>
            </span>
          </div>

          <div className="ballot-bars">
            {(ballotSides
              ? ballotSides.map((name, i) => ({ value: i + 1, emoji: '🎤', label: name }))
              : [...VOTE_OPTIONS].reverse()
            ).map((option) => {
              const count = ballotTally?.distribution[option.value - 1] ?? 0;
              return (
                <div className="ballot-bar" key={option.value}>
                  <span className="ballot-emoji">{option.emoji}</span>
                  <span className="ballot-label">{option.label}</span>
                  <span className="ballot-track">
                    <i style={{ width: `${Math.round((count / ballotBinMax) * 100)}%` }} />
                  </span>
                  <span className="ballot-count">{count}</span>
                </div>
              );
            })}
          </div>

          <div className="ballot-foot">
            <p className="queue-hint">
              {ballotTally && ballotTally.voteCount >= MIN_VOTERS_FOR_REWARD
                ? 'Participación suficiente: la puntuación cuenta entera en el ranking.'
                : `Faltan ${Math.max(0, MIN_VOTERS_FOR_REWARD - (ballotTally?.voteCount ?? 0))} votos para que la puntuación cuente entera.`}
            </p>
            <button
              className="btn btn-ghost"
              onClick={() => run('advance', () => api.advanceQueue(venueId), 'Votación cerrada — siguiente en subir')}
            >
              <SkipForward aria-hidden="true" /> Cerrar votación y seguir
            </button>
          </div>
        </div>
      )}
      </div>

      <div className="card queue-wait">
        <h2>En espera ({rows.length})</h2>
        {!rows.length ? (
          <p className="empty-state">La lista está vacía. Añade la primera canción o espera a que escaneen el QR.</p>
        ) : (
          <>
            <p className="queue-hint">Arrastra o usa las flechas para cambiar el orden.</p>
            <div
              className="queue-list"
              ref={listRef}
              onPointerMove={listMove}
            >
              <AnimatePresence initial={false}>
              {rows.map((entry, i) => (
                <motion.div
                  key={entry.id}
                  layout="position"
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: 24 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  className={`queue-row ${dragId === entry.id ? 'dragging' : ''}`}
                  data-row={entry.id}
                >
                  <div className="queue-row-main">
                    <button
                      type="button"
                      className="queue-grip"
                      title="Arrastra para reordenar"
                      aria-label={`Reordenar ${entry.title}`}
                      onPointerDown={(e) => gripDown(e, entry.id)}
                    >
                      <GripVertical aria-hidden="true" />
                    </button>
                    <span className={`queue-rank ${i === 0 ? 'next' : ''}`}>
                      {i + 1}
                      {i === 0 && <small>NEXT</small>}
                    </span>
                    <div className="queue-text">
                      <span className="queue-title">{entry.title}</span>
                      <span className="queue-meta">
                        <span className="q-chip"><Mic aria-hidden="true" /> {entry.singerName || 'Cantante'}</span>
                        <span className="q-chip table">{label(entry)}</span>
                        {entry.mode !== 'SOLO' && (
                          <span className={`q-chip mode ${entry.mode.toLowerCase()}`}>
                            {entry.mode === 'BATTLE' ? <Swords aria-hidden="true" /> : <Users aria-hidden="true" />}
                            {entry.mode === 'BATTLE' ? 'Battle' : 'Dúo'}
                          </span>
                        )}
                      </span>
                    </div>
                    <span className="queue-eta">{entry.eta || `~${(i + 1) * 4} min`}</span>
                    <div className="queue-actions">
                      <button type="button" className="icon-btn" title="Subir" aria-label={`Subir: ${entry.title}`} disabled={i === 0 || busy !== null} onClick={() => nudge(entry.id, -1)}>
                        <ChevronUp aria-hidden="true" />
                      </button>
                      <button type="button" className="icon-btn" title="Bajar" aria-label={`Bajar: ${entry.title}`} disabled={i === rows.length - 1 || busy !== null} onClick={() => nudge(entry.id, 1)}>
                        <ChevronDown aria-hidden="true" />
                      </button>
                      <button type="button" className="icon-btn" title="Cambiar mesa o cantante" aria-label={`Cambiar mesa o cantante: ${entry.title}`} aria-expanded={openRow?.id === entry.id && openRow.mode === 'assign'} onClick={() => setOpenRow(openRow?.id === entry.id && openRow.mode === 'assign' ? null : { mode: 'assign', id: entry.id })}>
                        <ArrowLeftRight aria-hidden="true" />
                      </button>
                      <button type="button" className="icon-btn" title="Editar canción" aria-label={`Editar canción: ${entry.title}`} aria-expanded={openRow?.id === entry.id && openRow.mode === 'edit'} onClick={() => setOpenRow(openRow?.id === entry.id && openRow.mode === 'edit' ? null : { mode: 'edit', id: entry.id })}>
                        <Pencil aria-hidden="true" />
                      </button>
                      <span className="gap" />
                      <ConfirmButton
                        className="icon-btn"
                        label={`Quitar de la lista: ${entry.title}`}
                        confirmLabel="¿Quitar?"
                        disabled={busy !== null}
                        onConfirm={() => run(`remove:${entry.id}`, () => api.removeSong(venueId, entry.id), 'Fuera de la lista')}
                      >
                        <Trash2 aria-hidden="true" />
                      </ConfirmButton>
                    </div>
                  </div>

                  {openRow?.id === entry.id && openRow.mode === 'edit' && (
                    <EditSongForm
                      entry={entry}
                      busy={busy === `edit:${entry.id}`}
                      onCancel={() => setOpenRow(null)}
                      onSave={(payload) =>
                        run(`edit:${entry.id}`, () => api.editSong(venueId, entry.id, payload), 'Canción actualizada').then((ok) => {
                          if (ok) setOpenRow(null);
                        })
                      }
                    />
                  )}

                  {openRow?.id === entry.id && openRow.mode === 'assign' && (
                    <AssignForm
                      entry={entry}
                      tables={tables}
                      singers={singers}
                      busy={busy === `assign:${entry.id}`}
                      onCancel={() => setOpenRow(null)}
                      onSave={(payload) =>
                        run(`assign:${entry.id}`, () => api.assignSong(venueId, payload), 'Canción reasignada').then((ok) => {
                          if (ok) setOpenRow(null);
                        })
                      }
                    />
                  )}
                </motion.div>
              ))}
              </AnimatePresence>
            </div>
          </>
        )}
      </div>
      </div>
    </div>
    </MotionConfig>
  );
}

function AddSongCard({
  venueId,
  tables,
  busy,
  onAdded,
  run,
}: {
  venueId: string;
  tables: ManagedTable[];
  busy: boolean;
  onAdded: () => void;
  run: (action: () => Promise<unknown>) => Promise<boolean>;
}) {
  const [tableId, setTableId] = useState(tables[0]?.id ?? '');
  const [singerName, setSingerName] = useState('');
  const [mode, setMode] = useState<Mode>('SOLO');
  const [head, setHead] = useState(false);
  const [picked, setPicked] = useState<{ videoId: string; title: string } | null>(null);

  useEffect(() => {
    if (!tableId && tables.length) setTableId(tables[0].id);
  }, [tables, tableId]);

  const canSave = Boolean(tableId && picked?.videoId && picked.title.trim() && singerName.trim());

  async function save() {
    if (!tableId || !picked?.videoId || !picked.title.trim()) return;
    const { videoId, title: songTitle } = picked;
    const ok = await run(() =>
      api.addSong(venueId, {
        tableId,
        video: videoId,
        title: songTitle.trim(),
        mode,
        singerName: singerName.trim() || undefined,
        head,
      }),
    );
    if (ok) {
      setPicked(null);
      setSingerName('');
      setHead(false);
      onAdded();
    }
  }

  return (
    <div>
      <p className="queue-hint">Para el que llegó sin celular y te lo pidió de palabra.</p>

      <div className="field-grid" style={{ marginBottom: 14 }}>
        <label className="q-field">
          <span>Mesa</span>
          <select value={tableId} onChange={(e) => setTableId(e.target.value)}>
            {tables.length === 0 && <option value="">Sin mesas…</option>}
            {tables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
                {t.pending ? ` · ${t.pending} en lista` : ''}
                {t.reservedTonight > 0 ? ' · Apartada' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="q-field">
          <span>Cantante</span>
          <input
            list="moe-singers"
            placeholder="Nombre o apodo"
            value={singerName}
            onChange={(e) => setSingerName(e.target.value)}
          />
        </label>
      </div>
      <p className="queue-hint" style={{ marginTop: -6, marginBottom: 12 }}>
        {!singerName.trim()
          ? 'El nombre sale en la pantalla y recibe el puntaje.'
          : !picked
            ? 'Busca la canción o pega el enlace de YouTube.'
            : 'Lista para añadir.'}
      </p>

      <SongSearch onPick={(p) => setPicked({ videoId: p.youtubeVideoId, title: p.title })} />

      {picked && (
        <div className="q-picked">
          <img
            src={`https://i.ytimg.com/vi/${picked.videoId}/default.jpg`}
            alt=""
            onError={(e) => ((e.currentTarget.style.display = 'none'))}
          />
          <div className="q-picked-fields">
            <input
              value={picked.title}
              onChange={(e) => setPicked({ ...picked, title: e.target.value })}
              placeholder="Título que se ve en la pantalla"
              autoFocus={!picked.title}
            />
            <p className="queue-hint">
              Video <code>{picked.videoId}</code> ·{' '}
              <button type="button" className="q-link" onClick={() => setPicked(null)}>
                elegir otro
              </button>
            </p>
          </div>
        </div>
      )}

      <div className="field-row" style={{ marginTop: 14, alignItems: 'center' }}>
        <select value={mode} onChange={(e) => setMode(e.target.value as Mode)} style={{ width: 120 }}>
          {MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
        <label className="q-check">
          <input type="checkbox" checked={head} onChange={(e) => setHead(e.target.checked)} />
          poner la primera
        </label>
        <span style={{ flex: 1 }} />
        <button className="btn" onClick={save} disabled={!canSave || busy}>
          {busy ? 'Añadiendo…' : 'Añadir'}
        </button>
      </div>
    </div>
  );
}

function EditSongForm({
  entry,
  busy,
  onCancel,
  onSave,
}: {
  entry: ManagedEntry;
  busy: boolean;
  onCancel: () => void;
  onSave: (payload: { title?: string; video?: string; mode?: Mode; singerName?: string }) => void;
}) {
  const [title, setTitle] = useState(entry.title);
  const [mode, setMode] = useState<Mode>(entry.mode);
  const [video, setVideo] = useState<string | null>(null);

  return (
    <div className="q-form">
      <div className="field-row">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título" style={{ flex: 1, minWidth: 200 }} />
        <select value={mode} onChange={(e) => setMode(e.target.value as Mode)} style={{ width: 120 }}>
          {MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
      </div>
      <SongSearch
        placeholder={`Otra versión de "${entry.title}"…`}
        onPick={(p) => setVideo(p.youtubeVideoId || null)}
      />
      {video && <p className="queue-hint">Video nuevo: <code>{video}</code></p>}
      <div className="field-row">
        <button
          className="btn"
          disabled={busy || (!title.trim() && !video)}
          onClick={() => onSave({ title: title.trim() || undefined, video: video ?? undefined, mode })}
        >
          {busy ? 'Guardando…' : 'Guardar cambios'}
        </button>
        <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

function AssignForm({
  entry,
  tables,
  singers,
  busy,
  onCancel,
  onSave,
}: {
  entry: ManagedEntry;
  tables: ManagedTable[];
  singers: ManagedSinger[];
  busy: boolean;
  onCancel: () => void;
  onSave: (payload: { queueEntryId: string; tableId?: string; userId?: string; singerName?: string }) => void;
}) {
  const [tableId, setTableId] = useState(entry.tableId);
  const [userId, setUserId] = useState('');
  const [singerName, setSingerName] = useState('');

  const changed = tableId !== entry.tableId || Boolean(userId) || Boolean(singerName.trim());

  return (
    <div className="q-form">
      <div className="field-grid">
        <label className="q-field">
          <span>Pasar a mesa</span>
          <select value={tableId} onChange={(e) => setTableId(e.target.value)}>
            {tables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
                {t.id === entry.tableId ? ' (actual)' : ''}
                {t.reservedTonight > 0 ? ' · Apartada' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="q-field">
          <span>Cantante de hoy</span>
          <select
            value={userId}
            onChange={(e) => {
              setUserId(e.target.value);
              setSingerName('');
            }}
          >
            <option value="">— sin cambiar —</option>
            {singers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.displayName} ({s.pending} en lista)
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="field-row" style={{ marginTop: 10, alignItems: 'center' }}>
        <input
          list="moe-singers"
          placeholder="…o escribe otro nombre"
          value={singerName}
          onChange={(e) => {
            setSingerName(e.target.value);
            setUserId('');
          }}
          style={{ flex: 1, minWidth: 180 }}
        />
        <button
          className="btn"
          disabled={!changed || busy}
          onClick={() =>
            onSave({
              queueEntryId: entry.id,
              tableId: tableId !== entry.tableId ? tableId : undefined,
              userId: userId || undefined,
              singerName: singerName.trim() || undefined,
            })
          }
        >
          {busy ? 'Moviendo…' : 'Mover'}
        </button>
        <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

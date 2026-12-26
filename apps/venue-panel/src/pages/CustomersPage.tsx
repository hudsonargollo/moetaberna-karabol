import { useEffect, useMemo, useState } from 'react';
import { api, type CustomerRecord, type CustomerRow } from '../lib/api';
import { RefreshCw } from 'lucide-react';
import { Drawer } from '../components/Drawer';

const PODIUM = ['🥇', '🥈', '🥉'];
const NIGHT_DAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

const STATUS_LABEL: Record<string, string> = {
  PENDING: 'en lista',
  PLAYING: 'cantando',
  COMPLETED: 'cantada',
  SKIPPED: 'saltada',
};
const MODE_LABEL: Record<string, string> = { SOLO: 'solo', DUO: 'dúo', BATTLE: 'batalla' };
const TIER_MEDAL: Record<string, string> = { BRONZE: '🥉', SILVER: '🥈', GOLD: '🥇' };

/** "mié 23/12" — the owners run two named nights, so the weekday carries more
 *  than the date does. */
function nightLabel(iso: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${NIGHT_DAYS[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function dayLabel(iso: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

function timeLabel(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "1 canción / 3 canciones" — the chips count real people, so a lone night must
 *  not read as "1 noches". */
function count(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * La ficha del cliente — quién se sentó, qué cantó y qué le dio el público.
 *
 * Two things the bar cannot get from the TV board: a ranking of who the room
 * actually voted for (not who earned the most weighted points), and the history
 * of one face — the nights they came, the tables they sat at, every song they
 * took the mic for.
 */
export function CustomersPage({ venueId, canSwitchVenue }: { venueId: string; canSwitchVenue: boolean }) {
  const [venues, setVenues] = useState<{ id: string; name: string }[]>([]);
  const [scopedVenue, setScopedVenue] = useState(venueId);
  const [rows, setRows] = useState<CustomerRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stamp, setStamp] = useState<Date | null>(null);

  const [query, setQuery] = useState('');
  const [onlyTonight, setOnlyTonight] = useState(false);
  const [scope, setScope] = useState<'tonight' | 'all'>('tonight');
  const [sort, setSort] = useState<'stars' | 'points' | 'visits' | 'recent'>('points');
  const [reload, setReload] = useState(0);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [record, setRecord] = useState<CustomerRecord | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);

  useEffect(() => {
    if (!canSwitchVenue) return;
    api.listVenues().then(setVenues).catch(() => setVenues([]));
  }, [canSwitchVenue]);

  useEffect(() => setScopedVenue(venueId), [venueId]);

  useEffect(() => {
    if (!scopedVenue) return;
    let cancelled = false;
    setRows(null);
    setError(null);
    api
      .listCustomers(scopedVenue)
      .then((data) => {
        if (cancelled) return;
        setRows(data.customers);
        setStamp(new Date());
      })
      .catch((err) => {
        if (cancelled) return;
        setRows([]);
        setError(err instanceof Error ? err.message : 'No se pudieron cargar los clientes');
      });
    return () => {
      cancelled = true;
    };
  }, [scopedVenue, reload]);

  useEffect(() => {
    if (!selectedId || !scopedVenue) {
      setRecord(null);
      return;
    }
    let cancelled = false;
    setRecord(null);
    setRecordError(null);
    api
      .customerRecord(scopedVenue, selectedId)
      .then((data) => !cancelled && setRecord(data))
      .catch((err) => {
        if (cancelled) return;
        setRecordError(err instanceof Error ? err.message : 'No se pudo abrir la ficha');
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, scopedVenue]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const starKey = scope === 'tonight' ? 'averageTonight' : 'average';
    const voteKey = scope === 'tonight' ? 'votesTonight' : 'votesReceived';
    const pointKey = scope === 'tonight' ? 'pointsTonight' : 'pointsTotal';
    return (rows ?? [])
      .filter((c) => (onlyTonight ? c.visitsTonight > 0 : true))
      .filter((c) =>
        !q ? true : (c.displayName ?? '').toLowerCase().includes(q) || (c.phone ?? '').includes(q) || (c.whatsapp ?? '').includes(q),
      )
      .sort((a, b) => {
        if (sort === 'stars') return (b[starKey] ?? 0) - (a[starKey] ?? 0) || b[voteKey] - a[voteKey];
        if (sort === 'visits') return b.visitsTotal - a.visitsTotal || b.songsTotal - a.songsTotal;
        if (sort === 'recent') return (b.lastSeen ?? '').localeCompare(a.lastSeen ?? '');
        return (
          b[pointKey] - a[pointKey] || (b[starKey] ?? 0) - (a[starKey] ?? 0) || b.visitsTotal - a.visitsTotal
        );
      });
  }, [rows, query, onlyTonight, sort, scope]);

  // Ranked on the raw gift from the room: the average the ballots left on their
  // turns, broken by how many ballots those turns gathered. Points deliberately
  // do not enter here — they are discounted by turnout and song variety.
  const ranking = useMemo(() => {
    const starKey = scope === 'tonight' ? 'averageTonight' : 'average';
    const voteKey = scope === 'tonight' ? 'votesTonight' : 'votesReceived';
    return (rows ?? [])
      .filter((c) => c[starKey] !== null)
      .sort((a, b) => (b[starKey] ?? 0) - (a[starKey] ?? 0) || b[voteKey] - a[voteKey])
      .slice(0, 10);
  }, [rows, scope]);

  const summary = useMemo(() => {
    const list = rows ?? [];
    const sangTonight = list.filter((c) => c.songsTonight > 0);
    const starPool = sangTonight.filter((c) => c.averageTonight !== null);
    const starWeight = starPool.reduce((n, c) => n + c.votesTonight, 0);
    return {
      tonight: list.filter((c) => c.visitsTonight > 0).length,
      total: list.length,
      songsTonight: list.reduce((n, c) => n + c.songsTonight, 0),
      votesTonight: list.reduce((n, c) => n + c.votesTonight, 0),
      houseStars: starWeight
        ? Math.round((starPool.reduce((n, c) => n + (c.averageTonight ?? 0) * c.votesTonight, 0) / starWeight) * 10) / 10
        : null,
    };
  }, [rows]);

  return (
    <div className="page page-wide">
      <div className="page-head">
        <div>
          <p className="page-eyebrow">Administración</p>
          <h1>Clientes</h1>
          <p className="page-sub">
            Quién se sentó, qué cantó y qué le dio el público. Toca un nombre para abrir su ficha.
            {stamp
              ? ` Actualizado ${String(stamp.getHours()).padStart(2, '0')}:${String(stamp.getMinutes()).padStart(2, '0')}.`
              : ''}
          </p>
        </div>
        <div className="clients-head">
          {canSwitchVenue && venues.length > 1 && (
            <select value={scopedVenue} onChange={(e) => setScopedVenue(e.target.value)}>
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          )}
          <input type="search" aria-label="Buscar cliente" placeholder="Buscar cliente" value={query} onChange={(e) => setQuery(e.target.value)} />
          <button className="btn btn-ghost" onClick={() => setReload((n) => n + 1)}>
            <RefreshCw aria-hidden="true" /> Actualizar
          </button>
        </div>
      </div>

      {error && <p className="msg-error">{error}</p>}

      <div className="stat-strip">
        <div className="stat">
          <span className="stat-num">{summary.tonight}</span>
          <span className="stat-label">sentados esta noche</span>
        </div>
        <div className="stat">
          <span className="stat-num">{summary.songsTonight}</span>
          <span className="stat-label">canciones de hoy</span>
        </div>
        <div className="stat">
          <span className="stat-num">{summary.votesTonight}</span>
          <span className="stat-label">votos del público</span>
        </div>
        <div className="stat">
          <span className="stat-num">{summary.houseStars !== null ? `★ ${summary.houseStars.toFixed(1)}` : '—'}</span>
          <span className="stat-label">promedio de la casa</span>
        </div>
        <div className="stat">
          <span className="stat-num">{summary.total}</span>
          <span className="stat-label">clientes en el registro</span>
        </div>
      </div>

      <div className="card">
        <div className="record-head">
          <div>
            <h2>Ranking del público</h2>
            <p className="page-sub">
              Ordenado por los ★ que el bar dio a cada uno en sus turnos, no por los puntos.
            </p>
          </div>
          <div className="scope-switch">
            <button aria-pressed={scope === 'tonight'} className={scope === 'tonight' ? 'scope-on' : 'btn btn-ghost'} onClick={() => setScope('tonight')}>
              Esta noche
            </button>
            <button aria-pressed={scope === 'all'} className={scope === 'all' ? 'scope-on' : 'btn btn-ghost'} onClick={() => setScope('all')}>
              Siempre
            </button>
          </div>
        </div>

        {ranking.length === 0 ? (
          <p className="empty-state">
            Todavía no hay turnos votados {scope === 'tonight' ? 'esta noche' : 'en el registro'}.
          </p>
        ) : (
          <div className="vote-rank">
            {ranking.map((c, i) => {
              const stars = (scope === 'tonight' ? c.averageTonight : c.average) ?? 0;
              const votes = scope === 'tonight' ? c.votesTonight : c.votesReceived;
              return (
                <button className="vote-rank-row" key={c.userId} onClick={() => setSelectedId(c.userId)}>
                  <span className="vote-rank-pos">{PODIUM[i] ?? i + 1}</span>
                  <span className="vote-rank-name">{c.displayName ?? 'Sin nombre'}</span>
                  <span className="vote-rank-stars">★ {stars.toFixed(1)}</span>
                  <span className="vote-rank-bar">
                    <span className="vote-rank-fill" style={{ width: `${(stars / 5) * 100}%` }} />
                  </span>
                  <span className="vote-rank-votes">
                    {votes} {votes === 1 ? 'voto' : 'votos'}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="card">
        <div className="record-head">
          <h2>Registro</h2>
          <label className="q-check">
            <input type="checkbox" checked={onlyTonight} onChange={(e) => setOnlyTonight(e.target.checked)} />
            solo los de esta noche
          </label>
          <select aria-label="Ordenar por" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
            <option value="points">Puntos</option>
            <option value="stars">★ del público</option>
            <option value="visits">Visitas</option>
            <option value="recent">Última visita</option>
          </select>
        </div>

        {rows === null ? (
          <p className="empty-state">Cargando clientes…</p>
        ) : rows.length === 0 ? (
          <p className="empty-state">Todavía nadie ha pasado por esta sede.</p>
        ) : visible.length === 0 ? (
          <p className="empty-state">Ningún cliente coincide con el filtro.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table data-table-rows">
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Noche</th>
                  <th>Visitas<small>hoy / total</small></th>
                  <th>Canciones<small>hoy / total</small></th>
                  <th>★</th>
                  <th>Votos recibidos<small>hoy / total</small></th>
                  <th>Puntos<small>hoy / total</small></th>
                  <th>Última visita</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((c) => (
                  <tr
                    key={c.userId}
                    className={selectedId === c.userId ? 'row-active' : undefined}
                    onClick={() => setSelectedId(c.userId)}
                  >
                    <td style={{ fontWeight: 700 }}>
                      {/* Makes the row reachable by keyboard; the click bubbles to the row. */}
                      <button type="button" className="name-btn">{c.displayName ?? 'Sin nombre'}</button>
                      {c.whatsapp && <span className="client-whatsapp">wa {c.whatsapp}</span>}
                      {c.phone && <span className="client-phone">{c.phone}</span>}
                    </td>
                    <td>
                      {c.visitsTonight > 0 ? (
                        <span className="pill pill-live">esta noche</span>
                      ) : (
                        <span className="empty-state">—</span>
                      )}
                    </td>
                    <td>
                      {c.visitsTonight} <span className="empty-state">/ {c.visitsTotal}</span>
                    </td>
                    <td>
                      {c.songsTonight}
                      <span className="empty-state">
                        {' / '}
                        {c.songsTotal} · {c.songsTotalDistinct} dist.
                      </span>
                    </td>
                    <td>
                      {c.averageTonight !== null
                        ? `★ ${c.averageTonight.toFixed(1)}`
                        : c.average !== null
                          ? <span className="empty-state">★ {c.average.toFixed(1)} siempre</span>
                          : '—'}
                    </td>
                    <td>
                      {c.votesTonight} <span className="empty-state">/ {c.votesReceived}</span>
                    </td>
                    <td style={{ color: 'var(--gold)', fontWeight: 700 }}>
                      {c.pointsTonight} <span className="empty-state">/ {c.pointsTotal}</span>
                    </td>
                    <td style={{ fontFamily: 'var(--font-mono)', color: 'var(--ink-soft)' }}>
                      {dayLabel(c.lastSeen)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedId && (
        <Drawer title="Ficha del cliente" onClose={() => setSelectedId(null)}>
          {recordError ? (
            <p className="msg-error">{recordError}</p>
          ) : !record ? (
            <p className="empty-state">Abriendo la ficha…</p>
          ) : (
            <>
              <div className="record-head">
                <div className="record-who">
                  {record.profile.avatar ? (
                    <img className="record-avatar" src={record.profile.avatar} alt="" />
                  ) : (
                    <span className="record-avatar record-avatar-empty">
                      {(record.profile.displayName ?? '?').slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <div>
                    <h2>{record.profile.displayName ?? 'Sin nombre'}</h2>
                    <p className="page-sub">
                      Cliente desde {dayLabel(record.profile.createdAt)}
                      {record.profile.whatsapp ? ` · wa ${record.profile.whatsapp}` : ''}
                      {record.profile.phone ? ` · ${record.profile.phone}` : ''}
                      {record.profile.email ? ` · ${record.profile.email}` : ''}
                    </p>
                  </div>
                </div>
              </div>

              <div className="record-chips">
                <span className="pill">{count(record.totals.nights, 'noche', 'noches')}</span>
                <span className="pill">{count(record.totals.songs, 'canción', 'canciones')}</span>
                <span className="pill">{count(record.totals.songsDistinct, 'distinta', 'distintas')}</span>
                <span className="pill">{record.totals.points} pts</span>
                <span className="pill">{record.totals.average !== null ? `★ ${record.totals.average.toFixed(1)}` : 'sin ★'}</span>
                <span className="pill">{count(record.votesCast, 'voto emitido', 'votos emitidos')}</span>
                {record.totals.best && (
                  <span className="pill pill-live">
                    mejor: {record.totals.best.title} · {record.totals.best.points} pts
                  </span>
                )}
              </div>

              <div className="record-cols">
                <section>
                  <h3>Las noches que vino</h3>
                  {record.nights.length === 0 ? (
                    <p className="empty-state">Ninguna entrada de mesa registrada.</p>
                  ) : (
                    <ul className="night-list">
                      {record.nights.map((n) => (
                        <li key={n.date}>
                          <strong>{nightLabel(n.date)}</strong>
                          <span className="night-tables">
                            {n.tables.map((t) => (
                              <span className="table-chip" key={t}>
                                {t}
                              </span>
                            ))}
                          </span>
                          {n.joins > 1 && <span className="empty-state"> {n.joins} mesas</span>}
                        </li>
                      ))}
                    </ul>
                  )}

                  <h3>Canjes</h3>
                  {record.rewards.length === 0 ? (
                    <p className="empty-state">Sin canjes todavía.</p>
                  ) : (
                    <ul className="reward-list">
                      {record.rewards.map((r) => (
                        <li key={r.id}>
                          <span>
                            {TIER_MEDAL[r.tier]} {r.discountPercent}%
                          </span>
                          <span className="empty-state">
                            {dayLabel(r.createdAt)} ·{' '}
                            {r.redeemedAt ? `canjeado ${dayLabel(r.redeemedAt)}` : 'abierto'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section>
                  <h3>Sus turnos</h3>
                  {record.songs.length === 0 ? (
                    <p className="empty-state">Vino a votar, todavía no subió al micrófono.</p>
                  ) : (
                    <ul className="turn-list">
                      {record.songs.map((s) => (
                        <li key={s.id}>
                          <div className="turn-main">
                            <strong>{s.title}</strong>
                            <span className="empty-state">
                              {nightLabel(s.createdAt)} {timeLabel(s.createdAt)} · {MODE_LABEL[s.mode] ?? s.mode} ·{' '}
                              {STATUS_LABEL[s.status] ?? s.status}
                            </span>
                          </div>
                          <div className="turn-score">
                            {s.score ? (
                              <>
                                <span className="turn-stars">
                                  ★ {s.score.averageVote !== null ? s.score.averageVote.toFixed(1) : '—'}
                                </span>
                                <span className="empty-state">
                                  {s.score.voteCount} {s.score.voteCount === 1 ? 'voto' : 'votos'}
                                </span>
                                <span className="turn-points">{s.score.points} pts</span>
                                {s.score.tier && <span className="pill">{TIER_MEDAL[s.score.tier]}</span>}
                              </>
                            ) : (
                              <span className="empty-state">sin votación</span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </>
          )}
        </Drawer>
      )}
    </div>
  );
}

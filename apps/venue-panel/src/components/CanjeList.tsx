import { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api, type Canje } from '../lib/api';

const when = (iso: string) =>
  new Date(iso).toLocaleString('es-BO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

const returned = (c: Canje) =>
  c.unit === 'POINTS' ? `${c.spent} puntos` : `${c.spent} ${c.spent === 1 ? 'canción' : 'canciones'}`;

function question(c: Canje) {
  const who = c.customer ?? 'este cliente';
  return [
    `¿Borrar el canje "${c.label}" de ${who}?`,
    c.redeemedAt ? 'Ya figura como entregado.' : 'Su código dejará de funcionar.',
    c.kind === 'prize' ? `Se le devuelven ${returned(c)}. El premio no se vuelve a generar esta noche.` : '',
    'No se puede deshacer.',
  ]
    .filter(Boolean)
    .join('\n');
}

/** The venue's canjes (or one customer's), each with its delete. */
export function CanjeList({
  venueId,
  userId,
  refresh,
  onDeleted,
}: {
  venueId: string;
  userId?: string;
  refresh?: unknown;
  onDeleted?: (canje: Canje) => void;
}) {
  const [rows, setRows] = useState<Canje[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(
    () =>
      api.listCanjes(venueId, userId).then(
        (data) => setRows(data),
        () => setError('No se pudieron cargar los canjes'),
      ),
    [venueId, userId],
  );

  useEffect(() => {
    setRows(null);
    setError(null);
    load();
  }, [load, refresh]);

  async function remove(c: Canje) {
    if (!window.confirm(question(c))) return;
    setBusy(c.id);
    setError(null);
    try {
      await api.deleteCanje(c);
      onDeleted?.(c);
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^\d+ · /, '') : 'No se pudo borrar');
    }
    await load();
    setBusy(null);
  }

  return (
    <>
      {error && <p className="msg-error" role="alert">{error}</p>}
      {rows === null ? (
        !error && <p className="empty-state">Cargando canjes…</p>
      ) : rows.length === 0 ? (
        <p className="empty-state">Sin canjes todavía.</p>
      ) : (
        <ul className="canje-list">
          {rows.map((c) => (
            <li key={`${c.kind}-${c.id}`} className={c.deletedAt ? 'is-deleted' : undefined}>
              <div className="canje-main">
                <strong>{userId ? c.label : (c.customer ?? 'Sin nombre')}</strong>
                <span>
                  {userId ? '' : `${c.label} · `}
                  {when(c.createdAt)} · {c.redeemedAt ? `canjeado ${when(c.redeemedAt)}` : 'abierto'}
                </span>
                {c.deletedAt && (
                  <span>
                    Borrado por {c.deletedBy} el {when(c.deletedAt)}
                  </span>
                )}
              </div>
              {!c.deletedAt && (
                <button
                  type="button"
                  className="btn btn-ghost btn-danger"
                  disabled={busy !== null}
                  onClick={() => remove(c)}
                  aria-label={`Borrar canje ${c.label} de ${c.customer ?? 'cliente sin nombre'}`}
                >
                  <Trash2 aria-hidden="true" /> Borrar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

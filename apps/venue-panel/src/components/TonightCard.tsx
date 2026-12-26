import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { api, type ScreenMode, type TonightMode } from '../lib/api';

const NAMES: Record<ScreenMode, string> = { karaoke: 'Karaoke', billboard: 'Cartelera y música' };

/** What the TV does tonight, and the one-night override for holidays and private events. */
export function TonightCard({ venueId, waiting }: { venueId: string; waiting: number }) {
  const [tonight, setTonight] = useState<TonightMode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api.tonightMode(venueId).then((t) => !cancelled && setTonight(t)).catch(() => {});
    load();
    // Picks up the 06:00 turnover, or another host's change.
    const timer = window.setInterval(load, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [venueId]);

  if (!tonight) return null;

  async function choose(mode: ScreenMode | null) {
    setBusy(true);
    setError('');
    try {
      setTonight(await api.setTonightMode(venueId, mode));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar');
    } finally {
      setBusy(false);
    }
  }

  const options: Array<[ScreenMode | null, string]> = [
    [null, `Automático (${NAMES[tonight.automatic]})`],
    ['karaoke', NAMES.karaoke],
    ['billboard', NAMES.billboard],
  ];

  const held = tonight.mode === 'billboard' && waiting > 0;

  return (
    <section className={`card tonight${held ? ' tonight--held' : ''}`} aria-labelledby="tonight-title">
      {held && (
        <div className="tonight-held" role="alert">
          <p>
            <strong>{waiting === 1 ? '1 canción en espera.' : `${waiting} canciones en espera.`}</strong> ¿Empezar el
            karaoke?
          </p>
          <button className="btn" disabled={busy} onClick={() => choose('karaoke')}>
            <Play aria-hidden="true" /> Empezar karaoke
          </button>
        </div>
      )}
      <div>
        <h2 id="tonight-title">Esta noche en la TV: {NAMES[tonight.mode]}</h2>
        <p className="page-sub">
          {tonight.mode === 'billboard'
            ? 'Las canciones pedidas quedan en espera hasta que haya karaoke.'
            : 'Los miércoles y jueves hay karaoke; el resto, cartelera y música.'}
          {tonight.override && ' El cambio a mano dura hasta las 6:00.'}
        </p>
        {error && <p className="msg-error" role="alert">{error}</p>}
      </div>
      <div className="tonight-options" role="group" aria-label="Qué muestra la TV esta noche">
        {options.map(([mode, label]) => (
          <button
            key={label}
            className={`btn ${tonight.override === mode ? '' : 'btn-ghost'}`}
            aria-pressed={tonight.override === mode}
            disabled={busy}
            onClick={() => choose(mode)}
          >
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}

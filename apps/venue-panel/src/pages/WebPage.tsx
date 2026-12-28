import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Trash2 } from 'lucide-react';
import { api, type SiteContent, type SiteItem } from '../lib/api';
import { API_URL } from '../lib/config';
import { posterFromFile, showDateText, tonightKey } from '../lib/poster';

const DAYS = [
  { day: 5, name: 'Viernes' },
  { day: 6, name: 'Sábado' },
] as const;

const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

// What moe.clubemkt.digital shows: the two concert slides on the home page and
// its photo gallery.
export function WebPage({ venueId }: { venueId: string }) {
  const [content, setContent] = useState<SiteContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState('');

  const load = useCallback(async () => {
    try {
      setContent(await api.siteContent(venueId));
      setError(null);
    } catch (e) {
      setError(message(e, 'No se pudo cargar'));
    }
  }, [venueId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function addPhotos(files: File[]) {
    let failed = '';
    for (const [i, file] of files.entries()) {
      setUploading(`Subiendo ${i + 1} de ${files.length}…`);
      try {
        await api.addSitePhoto(venueId, await posterFromFile(file));
      } catch (e) {
        failed = `${file.name}: ${message(e, 'No se pudo subir')}`;
      }
    }
    setUploading('');
    await load();
    if (failed) setError(failed);
  }

  async function remove(item: SiteItem, what: string) {
    if (!window.confirm(`¿Borrar ${what}?`)) return;
    try {
      await api.deleteSiteItem(venueId, item.id);
      await load();
    } catch (e) {
      setError(message(e, 'No se pudo borrar'));
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Web</h1>
          <p className="page-sub">
            Los conciertos de viernes y sábado de la portada y las fotos del sitio.{' '}
            <a href="/" target="_blank" rel="noreferrer">
              Ver el sitio <ExternalLink aria-hidden="true" size={14} />
            </a>
          </p>
        </div>
      </div>

      {error && <p className="msg-error" role="alert">{error}</p>}

      {content && (
        <>
          <div className="web-promos">
            {DAYS.map(({ day, name }) => (
              <PromoCard
                key={day}
                venueId={venueId}
                day={day}
                name={name}
                promo={content.promos.find((p) => p.day === day)}
                onSaved={load}
                onRemove={(item) => remove(item, `el concierto del ${name.toLowerCase()}`)}
              />
            ))}
          </div>

          <div className="card web-photos">
            <h2>Fotos ({content.photos.length}/24)</h2>
            <label className="q-field">
              Subir fotos
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp"
                disabled={Boolean(uploading)}
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  void addPhotos(files);
                }}
              />
            </label>
            <p className="page-sub" role="status">{uploading || 'Sube solo fotos del bar que puedas publicar.'}</p>
            <ul className="web-gallery">
              {content.photos.map((photo, i) => (
                <li key={photo.id}>
                  <img src={`${API_URL}${photo.image}`} alt={`Foto ${i + 1}`} loading="lazy" />
                  <button type="button" className="tab-btn" aria-label={`Borrar foto ${i + 1}`} onClick={() => remove(photo, 'esta foto')}>
                    <Trash2 aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}

function PromoCard({
  venueId,
  day,
  name,
  promo,
  onSaved,
  onRemove,
}: {
  venueId: string;
  day: 5 | 6;
  name: string;
  promo: SiteItem | undefined;
  onSaved: () => Promise<void>;
  onRemove: (item: SiteItem) => void;
}) {
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [poster, setPoster] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [failed, setFailed] = useState('');

  useEffect(() => {
    setTitle(promo?.title ?? '');
    setDetail(promo?.detail ?? '');
    setEventDate(promo?.eventDate ?? '');
    setPoster(null);
  }, [promo?.id, promo?.title, promo?.detail, promo?.eventDate, promo?.image]);

  const preview = poster ?? (promo?.image ? `${API_URL}${promo.image}` : null);
  const past = Boolean(promo?.eventDate && promo.eventDate < tonightKey());

  async function save() {
    setStatus('Guardando…');
    setFailed('');
    try {
      await api.savePromo(venueId, day, {
        title: title.trim(),
        detail: detail.trim() || null,
        eventDate: eventDate || null,
        ...(poster ? { imageUrl: poster } : {}),
      });
      await onSaved();
      setStatus('Guardado. Ya está en la portada.');
    } catch (e) {
      setStatus('');
      setFailed(message(e, 'No se pudo guardar'));
    }
  }

  return (
    <form
      className="card screen-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <h2>Concierto del {name.toLowerCase()}</h2>
      {past && <p className="msg-error">Esa fecha ya pasó: la portada muestra el aviso genérico.</p>}
      <div className="web-poster">
        {preview ? <img src={preview} alt={`Afiche del ${name.toLowerCase()}`} /> : <span>Sin afiche</span>}
      </div>
      <label className="q-field">
        Banda o evento
        <input required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="q-field">
        Detalle (hora, entrada…)
        <input maxLength={200} value={detail} onChange={(e) => setDetail(e.target.value)} />
      </label>
      <label className="q-field">
        Fecha (opcional){eventDate && `: ${showDateText(eventDate)}`}
        <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
      </label>
      <label className="q-field">
        Afiche
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) posterFromFile(file).then(setPoster, (err) => setFailed(message(err, 'No se pudo leer la imagen')));
          }}
        />
      </label>
      {failed && <p className="msg-error" role="alert">{failed}</p>}
      <div className="web-actions">
        <button type="submit" className="btn" disabled={!title.trim() || status === 'Guardando…'}>
          Guardar
        </button>
        {promo && (
          <button type="button" className="btn btn-ghost btn-danger" onClick={() => onRemove(promo)}>
            Quitar
          </button>
        )}
        <span role="status">{status}</span>
      </div>
    </form>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { api, type ScreenItem, type ScreenItemInput } from '../lib/api';
import { videoIdFromText } from '../components/SongSearch';
import { posterFromFile, showDateText, tonightKey } from '../lib/poster';

const KIND_LABEL: Record<ScreenItem['kind'], string> = {
  TEXT: 'Mensaje',
  IMAGE: 'Imagen',
  VIDEO: 'Video',
  CONCERT: 'Concierto',
};

const SCOPE_LABEL: Record<ScreenItem['scope'], string> = {
  PERSISTENT: 'Siempre',
  NIGHT: 'Solo esta noche',
  ONCE: 'Una vez (hoy)',
};

const SCOPE_HINT: Record<ScreenItem['scope'], string> = {
  PERSISTENT: 'Gira todas las noches hasta que lo desactives o lo borres.',
  NIGHT: 'Gira solo la noche de hoy y después se apaga solo.',
  ONCE: 'Sale una sola vez en la rotación de hoy.',
};

const EMPTY_FORM: ScreenItemInput = {
  kind: 'TEXT',
  text: '',
  imageUrl: '',
  videoId: '',
  eventDate: '',
  durationSec: 8,
  scope: 'PERSISTENT',
  active: true,
  sortOrder: 0,
};

// The bar's screens content. Messages, images and concert posters cycle on the TV and the patron's
// phone while the room votes (music keeps playing in the background); videos
// play on the TV when La Lista is empty.
export function ScreensPage({ venueId }: { venueId: string }) {
  const [items, setItems] = useState<ScreenItem[]>([]);
  const [night, setNight] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<ScreenItemInput>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.listScreenItems(venueId);
      setItems(res.items);
      setNight(res.night);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar');
    }
  }, [venueId]);

  useEffect(() => {
    void load();
  }, [load]);

  const kindMissing = {
    TEXT: !form.text?.trim(),
    IMAGE: !form.imageUrl?.trim(),
    VIDEO: !form.videoId?.trim(),
    CONCERT: !form.text?.trim() || !form.eventDate || !form.imageUrl?.trim(),
  }[form.kind];
  const uploaded = form.imageUrl?.startsWith('data:') ?? false;

  async function pickPoster(file: File | undefined) {
    if (!file) return;
    try {
      const imageUrl = await posterFromFile(file);
      setForm((f) => ({ ...f, imageUrl }));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer la imagen');
    }
  }

  async function save() {
    setSaving(true);
    setError(null);
    // The server refuses empty strings: send only the fields this item has.
    const payload = {
      ...form,
      text: form.text?.trim() || undefined,
      imageUrl: form.imageUrl?.trim() || undefined,
      videoId: form.videoId?.trim() || undefined,
      eventDate: form.eventDate || undefined,
    };
    try {
      if (editingId) await api.updateScreenItem(venueId, editingId, payload);
      else await api.createScreenItem(venueId, payload);
      setForm(EMPTY_FORM);
      setEditingId(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  }

  async function toggle(item: ScreenItem) {
    try {
      await api.updateScreenItem(venueId, item.id, { active: !item.active });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cambiar');
    }
  }

  async function remove(item: ScreenItem) {
    if (!window.confirm(`¿Borrar "${item.text ?? item.videoId ?? item.imageUrl?.slice(0, 40)}"?`)) return;
    try {
      await api.deleteScreenItem(venueId, item.id);
      if (editingId === item.id) {
        setEditingId(null);
        setForm(EMPTY_FORM);
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo borrar');
    }
  }

  function startEdit(item: ScreenItem) {
    setEditingId(item.id);
    setForm({
      kind: item.kind,
      text: item.text ?? '',
      imageUrl: item.imageUrl ?? '',
      videoId: item.videoId ?? '',
      eventDate: item.eventDate ?? '',
      durationSec: item.durationSec,
      scope: item.scope,
      active: item.active,
      sortOrder: item.sortOrder,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(EMPTY_FORM);
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Pantallas</h1>
          <p className="page-sub">
            Los mensajes y conciertos rotan durante el voto; los videos suenan cuando La Lista está vacía.
            {night && <> Noche actual: <strong>{night}</strong>.</>}
          </p>
        </div>
      </div>

      {error && <p className="msg-error" role="alert">{error}</p>}

      <div className="screens-grid">
      <div className="card screens-editor">
        <h2>{editingId ? 'Editar' : form.kind === 'CONCERT' ? 'Nuevo concierto' : 'Nuevo mensaje'}</h2>
        <div className="tv-preview" role="group" aria-label="Vista previa en la TV">
          {form.kind === 'TEXT' && (form.text?.trim() || <span className="is-empty">Así se verá en la TV</span>)}
          {form.kind === 'IMAGE' &&
            (form.imageUrl?.trim() ? <img src={form.imageUrl} alt="" /> : <span className="is-empty">Pega el enlace de la imagen</span>)}
          {form.kind === 'CONCERT' && (
            <div className="tv-concert">
              {form.imageUrl?.trim() && <img src={form.imageUrl} alt="" />}
              <div>
                <strong>{form.text?.trim() || 'Artista'}</strong>
                <span>{form.eventDate ? showDateText(form.eventDate) : 'Fecha del show'}</span>
              </div>
            </div>
          )}
          {form.kind === 'VIDEO' &&
            (videoIdFromText(form.videoId ?? '') ? (
              <img src={`https://i.ytimg.com/vi/${videoIdFromText(form.videoId ?? '')}/hqdefault.jpg`} alt="" />
            ) : (
              <span className="is-empty">Pega el enlace del video</span>
            ))}
        </div>
        <div className="screen-form">
          <div className="field-row">
            <label className="q-field">
              Tipo
              <select
                value={form.kind}
                onChange={(e) => {
                  const kind = e.target.value as ScreenItem['kind'];
                  // A poster needs longer on screen than a one-line message.
                  setForm({ ...form, kind, durationSec: kind === 'CONCERT' ? 12 : 8 });
                }}
              >
                <option value="TEXT">Mensaje (letras grandes)</option>
                <option value="CONCERT">Concierto (afiche con fecha)</option>
                <option value="IMAGE">Imagen (promo)</option>
                <option value="VIDEO">Video (solo TV con la lista vacía)</option>
              </select>
            </label>
            <label className="q-field">
              Segundos en pantalla
              <input
                type="number"
                min={3}
                max={120}
                value={form.durationSec ?? 8}
                onChange={(e) => setForm({ ...form, durationSec: Number(e.target.value) })}
              />
            </label>
            {form.kind !== 'CONCERT' && (
              <label className="q-field">
                Cuándo gira
                <select
                  value={form.scope}
                  onChange={(e) => setForm({ ...form, scope: e.target.value as ScreenItem['scope'] })}
                >
                  <option value="PERSISTENT">Siempre</option>
                  <option value="NIGHT">Solo esta noche</option>
                  <option value="ONCE">Una vez (hoy)</option>
                </select>
              </label>
            )}
          </div>

          {form.kind === 'TEXT' && (
            <label className="q-field">
              El mensaje
              <input
                placeholder="¡La próxima ronda de tragos la invita Moe!"
                maxLength={120}
                value={form.text ?? ''}
                onChange={(e) => setForm({ ...form, text: e.target.value })}
              />
            </label>
          )}
          {form.kind === 'CONCERT' && (
            <>
              <div className="field-row">
                <label className="q-field">
                  Artista o banda
                  <input maxLength={120} value={form.text ?? ''} onChange={(e) => setForm({ ...form, text: e.target.value })} />
                </label>
                <label className="q-field">
                  Fecha del show
                  <input
                    type="date"
                    min={tonightKey()}
                    value={form.eventDate ?? ''}
                    onChange={(e) => setForm({ ...form, eventDate: e.target.value })}
                  />
                </label>
              </div>
              <div className="field-row">
                <label className="q-field">
                  Subir afiche
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      void pickPoster(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
                <label className="q-field">
                  o pega un enlace
                  <input
                    placeholder={uploaded ? 'Afiche subido' : 'https://…/afiche.jpg'}
                    value={uploaded ? '' : (form.imageUrl ?? '')}
                    onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                  />
                </label>
              </div>
            </>
          )}
          {form.kind === 'IMAGE' && (
            <div className="field-row">
              <label className="q-field" style={{ flex: 1 }}>
                Enlace de la imagen (https://…)
                <input
                  placeholder="https://…/promo.jpg"
                  value={form.imageUrl ?? ''}
                  onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                />
              </label>
            </div>
          )}
          {form.kind === 'VIDEO' && (
            <label className="q-field">
              Video de YouTube (enlace o id)
              <input
                placeholder="https://youtu.be/…  o el id de 11 letras"
                value={form.videoId ?? ''}
                onChange={(e) => setForm({ ...form, videoId: e.target.value })}
              />
            </label>
          )}

          <div className="field-row">
            <label className="q-check">
              <input
                type="checkbox"
                checked={form.active ?? true}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
              />
              Activo (se muestra en las pantallas)
            </label>
            <label className="q-field" style={{ width: 90 }}>
              Orden
              <input
                type="number"
                min={0}
                max={999}
                value={form.sortOrder ?? 0}
                onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) })}
              />
            </label>
            <span style={{ flex: 1 }} />
            {editingId && (
              <button className="btn btn-ghost" onClick={cancelEdit}>
                Cancelar
              </button>
            )}
            <button className="btn" onClick={save} disabled={saving || kindMissing}>
              {editingId ? 'Guardar cambios' : 'Añadir'}
            </button>
          </div>
          <p className="page-sub" style={{ marginTop: 0 }}>
            {form.kind === 'CONCERT'
              ? 'Sale en la TV entre canciones y se retira solo después del show.'
              : SCOPE_HINT[(form.scope ?? 'PERSISTENT') as ScreenItem['scope']]}
          </p>
        </div>
      </div>

      <div className="screens-items">
      {items.length === 0 && !error && (
        <p className="empty-state">Todavía no hay mensajes. Añade el primero con el formulario.</p>
      )}

      <div className="screen-list">
        {items.map((item) => (
          <div key={item.id} className={`screen-item-row ${item.active ? '' : 'is-off'}`}>
            <div className="screen-item-preview">
              {item.kind === 'TEXT' && <span className="screen-item-text">{item.text}</span>}
              {item.kind === 'IMAGE' && item.imageUrl && (
                <img
                  className="screen-item-thumb"
                  src={item.imageUrl}
                  alt=""
                  onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')}
                />
              )}
              {item.kind === 'CONCERT' && (
                <span className="screen-item-video">
                  {item.imageUrl && <img className="screen-item-thumb" src={item.imageUrl} alt="" />}
                  <span className="screen-item-text">{item.text}</span>
                </span>
              )}
              {item.kind === 'VIDEO' && (
                <span className="screen-item-video">
                  {item.videoId && (
                    <img
                      className="screen-item-thumb"
                      src={`https://i.ytimg.com/vi/${item.videoId}/mqdefault.jpg`}
                      alt=""
                      onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')}
                    />
                  )}
                  <span>▶ {item.videoId}</span>
                </span>
              )}
            </div>
            <div className="screen-item-meta">
              <span className="pill">{KIND_LABEL[item.kind]}</span>
              {item.kind === 'CONCERT' && item.eventDate ? (
                <span className="pill">
                  {item.eventDate < tonightKey() ? 'Ya pasó · ' : ''}
                  {showDateText(item.eventDate)}
                </span>
              ) : (
                <span className="pill">{SCOPE_LABEL[item.scope]}</span>
              )}
              {item.scope !== 'PERSISTENT' && item.slot && <span className="pill">noche: {item.slot}</span>}
              <span className="screen-item-detail">{item.durationSec}s en pantalla</span>
            </div>
            <div className="screen-item-actions">
              <label className="q-check" title="Activo / pausado">
                <input type="checkbox" checked={item.active} onChange={() => toggle(item)} />
                {item.active ? 'Activo' : 'Pausado'}
              </label>
              <button className="btn btn-ghost" onClick={() => startEdit(item)}>
                Editar
              </button>
              <button className="btn btn-ghost btn-danger" onClick={() => remove(item)}>
                Borrar
              </button>
            </div>
          </div>
        ))}
      </div>
      </div>
      </div>
    </div>
  );
}

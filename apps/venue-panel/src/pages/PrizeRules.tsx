import { useEffect, useState, type FormEvent } from 'react';
import { Pause, Pencil, Play, Plus, Save, Trash2 } from 'lucide-react';
import { DEFAULT_PRIZE, MIN_VOTERS_FOR_REWARD, type PrizeGoal } from '@karaokebo/shared';
import { api, type PrizeRule, type PrizeSettings, type TierDiscount } from '../lib/api';

type Draft = Omit<PrizeRule, 'id'> & { id?: string };

const BLANK: Draft = { ...DEFAULT_PRIZE, active: true };

const goalText = (r: PrizeRule) =>
  r.goalType === 'SONGS'
    ? `${r.goalValue} ${r.goalValue === 1 ? 'canción cantada' : 'canciones cantadas'}`
    : `${r.goalValue} puntos de premio`;

const TIER_NAME: Record<TierDiscount['tier'], string> = { GOLD: 'Oro', SILVER: 'Plata', BRONZE: 'Bronce' };
// The score is the 1-5 vote average stretched to 0-100 (shared/voting.ts).
const stars = (score: number) => (1 + score / 25).toFixed(1);

const reason = (err: unknown) => (err instanceof Error ? err.message.replace(/^\d+ · /, '') : 'No se pudo guardar');

/** What singing earns at this venue. Staff read it; the admin edits it. */
export function PrizeRules({ venueId, canEdit }: { venueId: string; canEdit: boolean }) {
  const [rules, setRules] = useState<PrizeRule[] | null>(null);
  const [settings, setSettings] = useState<PrizeSettings | null>(null);
  const [discounts, setDiscounts] = useState<TierDiscount[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  async function load() {
    const data = await api.prizeRules(venueId);
    setRules(data.rules);
    setSettings(data.settings);
    setDiscounts(data.discounts);
  }

  useEffect(() => {
    load().catch((err) => setError(reason(err)));
  }, [venueId]);

  async function run(work: () => Promise<unknown>, done: string) {
    setError(null);
    setSaved(null);
    try {
      await work();
      await load();
      setSaved(done);
      return true;
    } catch (err) {
      setError(reason(err));
      return false;
    }
  }

  async function saveRule(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const { id, goalType, ...rest } = draft;
    const ok = await run(
      () => (id ? api.updatePrizeRule(id, rest) : api.createPrizeRule(venueId, { ...rest, goalType })),
      'Premio guardado',
    );
    if (ok) setDraft(null);
  }

  function removeRule(rule: PrizeRule) {
    const question = `¿Borrar el premio "${rule.name}"?\nNadie podrá ganarlo de nuevo. Los canjes ya ganados siguen valiendo y quedan en el historial.\nNo se puede deshacer.`;
    if (!window.confirm(question)) return;
    if (draft?.id === rule.id) setDraft(null);
    run(() => api.deletePrizeRule(rule.id), 'Premio borrado');
  }

  function removeDiscount(d: TierDiscount) {
    const question = `¿Borrar el descuento ${TIER_NAME[d.tier]} (${d.percent}%)?\nLas canciones dejan de generarlo. Los códigos ya entregados siguen valiendo.`;
    if (window.confirm(question)) run(() => api.offerTierDiscount(venueId, d.tier, false), 'Descuento borrado');
  }

  function saveSettings(e: FormEvent) {
    e.preventDefault();
    if (settings) run(() => api.savePrizeSettings(venueId, settings), 'Puntos guardados');
  }

  const number = (value: string) => Math.max(0, Math.trunc(Number(value) || 0));
  const usesPoints = rules?.some((r) => r.goalType === 'POINTS') || draft?.goalType === 'POINTS';

  return (
    <section className="prize-rules" aria-labelledby="prize-rules-title">
      <h2 id="prize-rules-title">Premios por cantar</h2>
      <p className="page-sub">
        El cliente ve cuánto le falta y recibe un QR al llegar. Cuentan las canciones cantadas en el escenario, no las saltadas.
      </p>

      {error && <p className="msg-error" role="alert">{error}</p>}
      {saved && <p className="msg-success" role="status">{saved}</p>}

      {rules?.length === 0 && !draft && <p className="page-sub">Todavía no hay ningún premio.</p>}

      {rules?.map((rule) => (
        <div key={rule.id} className="card prize-rule">
          <div className="prize-rule-text">
            <strong>{rule.name}</strong>
            <span>
              {goalText(rule)} · máximo {rule.nightlyLimit} por persona y noche
            </span>
          </div>
          <span className="pill">{rule.active ? 'Activo' : 'Pausado'}</span>
          {canEdit && (
            <>
              <button className="btn btn-ghost" onClick={() => setDraft(rule)} aria-label={`Editar ${rule.name}`}>
                <Pencil aria-hidden="true" /> Editar
              </button>
              <button
                className="btn btn-ghost"
                aria-label={`${rule.active ? 'Pausar' : 'Activar'} ${rule.name}`}
                onClick={() =>
                  run(() => api.updatePrizeRule(rule.id, { active: !rule.active }), rule.active ? 'Premio pausado' : 'Premio activado')
                }
              >
                {rule.active ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />} {rule.active ? 'Pausar' : 'Activar'}
              </button>
              <button className="btn btn-ghost btn-danger" aria-label={`Borrar premio ${rule.name}`} onClick={() => removeRule(rule)}>
                <Trash2 aria-hidden="true" /> Borrar
              </button>
            </>
          )}
        </div>
      ))}

      {canEdit && rules && !draft && (
        <button className="btn" onClick={() => setDraft(BLANK)}>
          <Plus aria-hidden="true" /> Nuevo premio
        </button>
      )}

      {draft && (
        <form className="card screen-form" onSubmit={saveRule}>
          <label className="q-field">
            <span>Premio</span>
            <input required maxLength={60} autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <label className="q-field">
            <span>Se gana por</span>
            <select
              value={draft.goalType}
              disabled={!!draft.id}
              onChange={(e) => setDraft({ ...draft, goalType: e.target.value as PrizeGoal })}
            >
              <option value="SONGS">Canciones cantadas</option>
              <option value="POINTS">Puntos de premio</option>
            </select>
          </label>
          <label className="q-field">
            <span>Cuántas hacen falta</span>
            <input
              type="number"
              required
              min={1}
              max={100000}
              value={draft.goalValue || ''}
              onChange={(e) => setDraft({ ...draft, goalValue: number(e.target.value) })}
            />
          </label>
          <label className="q-field">
            <span>Máximo por noche</span>
            <input
              type="number"
              required
              min={1}
              max={20}
              value={draft.nightlyLimit || ''}
              onChange={(e) => setDraft({ ...draft, nightlyLimit: number(e.target.value) })}
            />
          </label>
          <div className="prize-actions">
            <button className="btn" type="submit">
              <Save aria-hidden="true" /> Guardar
            </button>
            <button className="btn btn-ghost" type="button" onClick={() => setDraft(null)}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {discounts.length > 0 && (
        <>
          <h3 className="prize-subhead">Descuentos por votos</h3>
          <p className="page-sub">
            Salen solos cuando una canción recibe {MIN_VOTERS_FOR_REWARD} votos o más con buena nota. No tienen límite por noche.
          </p>
          {discounts.map((d) => (
            <div key={d.tier} className="card prize-rule">
              <div className="prize-rule-text">
                <strong>
                  {TIER_NAME[d.tier]} · {d.percent ? `${d.percent}% de descuento` : 'borrado'}
                </strong>
                <span>Desde {stars(d.minScore)} estrellas de promedio</span>
              </div>
              <span className="pill">{d.percent ? 'Activo' : 'Borrado'}</span>
              {canEdit &&
                (d.percent ? (
                  <button
                    className="btn btn-ghost btn-danger"
                    aria-label={`Borrar descuento ${TIER_NAME[d.tier]}`}
                    onClick={() => removeDiscount(d)}
                  >
                    <Trash2 aria-hidden="true" /> Borrar
                  </button>
                ) : (
                  <button
                    className="btn btn-ghost"
                    aria-label={`Volver a ofrecer el descuento ${TIER_NAME[d.tier]}`}
                    onClick={() => run(() => api.offerTierDiscount(venueId, d.tier, true), 'Descuento activado')}
                  >
                    <Plus aria-hidden="true" /> Volver a ofrecer
                  </button>
                ))}
            </div>
          ))}
        </>
      )}

      {canEdit && settings && (
        <form className="card screen-form" onSubmit={saveSettings}>
          {usesPoints && (
            <>
              <label className="q-field">
                <span>Puntos por canción</span>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  value={settings.pointsPerSong}
                  onChange={(e) => setSettings({ ...settings, pointsPerSong: number(e.target.value) })}
                />
              </label>
              <label className="q-field">
                <span>Puntos por voto</span>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  value={settings.pointsPerVote}
                  onChange={(e) => setSettings({ ...settings, pointsPerVote: number(e.target.value) })}
                />
              </label>
            </>
          )}
          <label className="q-field">
            <span>Una canción cuenta desde (segundos)</span>
            <input
              type="number"
              min={0}
              max={600}
              value={settings.prizeMinSongSeconds}
              onChange={(e) => setSettings({ ...settings, prizeMinSongSeconds: number(e.target.value) })}
            />
          </label>
          <div className="prize-actions">
            <button className="btn btn-ghost" type="submit">
              <Save aria-hidden="true" /> Guardar ajustes
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

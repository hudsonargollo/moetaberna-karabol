import { useState } from 'react';
import { Check, Search } from 'lucide-react';
import { api, type Redemption, type RewardRedemption } from '../lib/api';
import { PrizeRules } from './PrizeRules';
import { CanjeList } from '../components/CanjeList';

const TIER_LABEL: Record<RewardRedemption['tier'], string> = {
  GOLD: 'Oro',
  SILVER: 'Plata',
  BRONZE: 'Bronce',
};

// 3.5 QR Redemption — bartender types/scans the patron's code, sees the tier
// + matching POS discount to apply in Loyverse, then marks it redeemed.
export function RedeemPage({ venueId, canEdit }: { venueId: string; canEdit: boolean }) {
  const [qrCode, setQrCode] = useState('');
  const [redemption, setRedemption] = useState<Redemption | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function lookup() {
    setError(null);
    setRedemption(null);
    try {
      setRedemption(await api.verifyReward(qrCode.trim()));
    } catch {
      setError('Código no encontrado');
    }
  }

  async function redeem() {
    if (!redemption) return;
    try {
      setRedemption(await api.redeemReward(redemption.qrCode));
    } catch (err) {
      // The server says why ("ya canjeó uno hoy"); the status code in front is for us, not the bartender.
      const why = err instanceof Error ? err.message.replace(/^\d+ · /, '') : '';
      setError(why && why !== 'Already redeemed' ? why : 'No se pudo canjear — puede que ya esté usado');
    }
  }

  return (
    <div className="page page-narrow">
      <div className="page-head">
        <div>
          <h1>Canjear un premio</h1>
          <p className="page-sub">Escanea el QR del cliente o escribe su código.</p>
        </div>
      </div>

      <div className="card">
        <div className="field-row redeem-form">
          <input
            className="redeem-input"
            aria-label="Código del premio"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            placeholder="Escanea o escribe el código"
            value={qrCode}
            onChange={(e) => setQrCode(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && lookup()}
          />
          <button className="btn" onClick={lookup} disabled={!qrCode.trim()}>
            <Search aria-hidden="true" /> Buscar
          </button>
        </div>
      </div>

      {error && <p className="msg-error" role="alert">{error}</p>}

      <div aria-live="polite">
      {redemption && (
        <div className="card redeem-result">
          <strong style={{ fontSize: '1.25rem' }}>{redemption.user.displayName ?? 'Cliente'}</strong>
          {redemption.kind === 'prize' ? (
            <>
              <span className="redeem-prize">{redemption.prizeName}</span>
              <p style={{ color: 'var(--ink-soft)', marginTop: 16 }}>Premio de la casa: entrégalo y márcalo canjeado.</p>
            </>
          ) : (
            <>
              <span className="redeem-percent">{redemption.discountPercent}%</span>
              <span className={`pill ${redemption.tier.toLowerCase()}`}>{TIER_LABEL[redemption.tier]}</span>
              {redemption.posDiscountId ? (
                <p style={{ color: 'var(--ink-soft)', marginTop: 16 }}>
                  Aplica el descuento de Loyverse id: <code style={{ fontFamily: 'var(--font-mono)' }}>{redemption.posDiscountId}</code>
                </p>
              ) : (
                <p style={{ color: 'var(--ink-soft)', marginTop: 16 }}>
                  Sin descuento del POS — aplica {redemption.discountPercent}% a mano.
                </p>
              )}
            </>
          )}
          {redemption.redeemedAt ? (
            <p className="msg-success">Ya canjeado el {new Date(redemption.redeemedAt).toLocaleString('es-BO')}</p>
          ) : (
            <button className="btn" onClick={redeem}>
              <Check aria-hidden="true" /> Marcar canjeado
            </button>
          )}
        </div>
      )}
      </div>

      {venueId && (
        <section className="canjes" aria-labelledby="canjes-title">
          <h2 id="canjes-title">Canjes</h2>
          <CanjeList
            venueId={venueId}
            refresh={redemption?.redeemedAt}
            onDeleted={(c) => setRedemption((shown) => (shown?.id === c.id ? null : shown))}
          />
        </section>
      )}

      {venueId && <PrizeRules key={venueId} venueId={venueId} canEdit={canEdit} />}
    </div>
  );
}

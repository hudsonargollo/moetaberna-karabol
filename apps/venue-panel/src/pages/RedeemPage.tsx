import { useState } from 'react';
import { api, type RewardRedemption } from '../lib/api';

const TIER_LABEL: Record<RewardRedemption['tier'], string> = {
  GOLD: 'Oro',
  SILVER: 'Plata',
  BRONZE: 'Bronce',
};

// 3.5 QR Redemption — bartender types/scans the patron's code, sees the tier
// + matching POS discount to apply in Loyverse, then marks it redeemed.
export function RedeemPage() {
  const [qrCode, setQrCode] = useState('');
  const [redemption, setRedemption] = useState<RewardRedemption | null>(null);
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
    } catch {
      setError('No se pudo canjear — puede que ya esté usado');
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="page-eyebrow">Canjes</p>
          <h1>Canjear un premio</h1>
        </div>
      </div>

      <div className="card">
        <div className="field-row">
          <input
            placeholder="Escanea o escribe el código"
            value={qrCode}
            onChange={(e) => setQrCode(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && lookup()}
            style={{ flex: 1, minWidth: 220 }}
          />
          <button className="btn" onClick={lookup} disabled={!qrCode.trim()}>
            Buscar
          </button>
        </div>
      </div>

      {error && <p className="msg-error">{error}</p>}

      {redemption && (
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <strong style={{ fontSize: '1.05rem' }}>{redemption.user.displayName ?? 'Cliente'}</strong>
            <span className={`pill ${redemption.tier.toLowerCase()}`}>
              {TIER_LABEL[redemption.tier]} · {redemption.discountPercent}% de descuento
            </span>
          </div>
          {redemption.posDiscountId ? (
            <p style={{ color: 'var(--ink-soft)', marginBottom: 14 }}>
              Aplica el descuento de Loyverse id: <code style={{ fontFamily: 'var(--font-mono)' }}>{redemption.posDiscountId}</code>
            </p>
          ) : (
            <p style={{ color: 'var(--ink-soft)', marginBottom: 14 }}>
              Sin descuento del POS — aplica {redemption.discountPercent}% a mano.
            </p>
          )}
          {redemption.redeemedAt ? (
            <p className="empty-state">Ya canjeado el {new Date(redemption.redeemedAt).toLocaleString('es-BO')}</p>
          ) : (
            <button className="btn" onClick={redeem}>
              Marcar canjeado
            </button>
          )}
        </div>
      )}
    </div>
  );
}

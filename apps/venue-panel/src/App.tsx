import { useEffect, useMemo, useState } from 'react';
import { Login } from './pages/Login';
import { QueueDashboard } from './pages/QueueDashboard';
import { RedeemPage } from './pages/RedeemPage';
import { AdminPage } from './pages/AdminPage';
import { decodeToken } from './lib/auth';
import { api, type Venue } from './lib/api';

const DEV_VENUE_ID = import.meta.env.VITE_DEV_VENUE_ID ?? '';

type Tab = 'queue' | 'redeem' | 'admin';

export function App() {
  const [token, setToken] = useState<string | null>(localStorage.getItem('token'));
  const claims = useMemo(() => (token ? decodeToken(token) : null), [token]);
  const isSuperAdmin = claims?.role === 'SUPER_ADMIN';
  const isAdminPath = typeof window !== 'undefined' && window.location.pathname.includes('/admin');
  const [tab, setTab] = useState<Tab>(isSuperAdmin || isAdminPath ? 'admin' : 'queue');
  const [venues, setVenues] = useState<Venue[]>([]);
  const [selectedVenueId, setSelectedVenueId] = useState<string>('');

  useEffect(() => {
    if (isSuperAdmin || isAdminPath) setTab('admin');
  }, [isSuperAdmin, isAdminPath]);

  useEffect(() => {
    if (!token) return;
    if (claims?.venueId) {
      setSelectedVenueId(claims.venueId);
    } else if (DEV_VENUE_ID) {
      setSelectedVenueId(DEV_VENUE_ID);
    } else {
      api.listVenues().then((list) => {
        setVenues(list);
        if (list.length > 0) setSelectedVenueId(list[0].id);
      }).catch(() => {});
    }
  }, [token, claims]);

  if (!token) return <Login onLoggedIn={setToken} />;

  function logout() {
    localStorage.removeItem('token');
    setToken(null);
  }

  const activeVenueId = claims?.venueId || selectedVenueId || DEV_VENUE_ID;

  return (
    <div className="app-shell">
      <nav className="topbar">
        <span className="brand">
          Moe<span className="dot">Taberna</span>
        </span>
        {isSuperAdmin && (
          <button className="tab-btn" onClick={() => setTab('admin')} disabled={tab === 'admin'}>
            Venues
          </button>
        )}
        <button className="tab-btn" onClick={() => setTab('queue')} disabled={tab === 'queue'}>
          Live Queue
        </button>
        <button className="tab-btn" onClick={() => setTab('redeem')} disabled={tab === 'redeem'}>
          Redeem
        </button>
        {activeVenueId && (
          <a
            className="tab-btn"
            href={`/board?venue=${activeVenueId}`}
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--accent, #38bdf8)' }}
          >
            📺 TV Board ↗
          </a>
        )}
        {venues.length > 1 && !claims?.venueId && (
          <select
            value={selectedVenueId}
            onChange={(e) => setSelectedVenueId(e.target.value)}
            style={{ marginLeft: 12, background: 'var(--surface-2)', color: 'var(--ink)', border: '1px solid var(--line)', padding: '4px 8px' }}
          >
            {venues.map((v) => (
              <option key={v.id} value={v.id}>{v.name}</option>
            ))}
          </select>
        )}
        <span style={{ flex: 1 }} />
        <button className="tab-btn" onClick={logout}>
          Log out
        </button>
      </nav>
      {tab === 'admin' && isSuperAdmin ? (
        <AdminPage />
      ) : tab === 'queue' ? (
        activeVenueId ? (
          <QueueDashboard venueId={activeVenueId} token={token} />
        ) : (
          <div style={{ padding: 40, textAlign: 'center', color: 'var(--ink-soft)' }}>
            Cargando venue o no hay venues creados. Usa la pestaña Venues para crear uno.
          </div>
        )
      ) : (
        <RedeemPage />
      )}
    </div>
  );
}

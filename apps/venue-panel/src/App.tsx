import { useEffect, useMemo, useState } from 'react';
import { Building2, Gift, Globe, ListMusic, LogOut, MonitorPlay, Music, Tv, Users } from 'lucide-react';
import './staff.css';
import { Login } from './pages/Login';
import { QueueDashboard } from './pages/QueueDashboard';
import { RedeemPage } from './pages/RedeemPage';
import { AdminPage } from './pages/AdminPage';
import { CustomersPage } from './pages/CustomersPage';
import { ScreensPage } from './pages/ScreensPage';
import { MusicPage } from './pages/MusicPage';
import { WebPage } from './pages/WebPage';
import { BrandMark } from './components/BrandMark';
import { decodeToken } from './lib/auth';
import { api, type Venue } from './lib/api';

const DEV_VENUE_ID = import.meta.env.VITE_DEV_VENUE_ID ?? '';

type Tab = 'queue' | 'pantallas' | 'musica' | 'web' | 'redeem' | 'clientes' | 'admin';

export function App() {
  const [token, setToken] = useState<string | null>(localStorage.getItem('token'));
  const claims = useMemo(() => (token ? decodeToken(token) : null), [token]);
  const isSuperAdmin = claims?.role === 'SUPER_ADMIN';
  const path = typeof window !== 'undefined' ? window.location.pathname : '';
  const isAdminPath = path.includes('/admin');
  const isCustomersPath = path.includes('/clientes');
  const [tab, setTab] = useState<Tab>(
    isCustomersPath ? 'clientes' : isSuperAdmin || isAdminPath ? 'admin' : 'queue',
  );
  const [venues, setVenues] = useState<Venue[]>([]);
  const [selectedVenueId, setSelectedVenueId] = useState<string>('');

  useEffect(() => {
    if (isCustomersPath) setTab('clientes');
    else if (isSuperAdmin || isAdminPath) setTab('admin');
  }, [isSuperAdmin, isAdminPath, isCustomersPath]);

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
  // The shell speaks the same Spanish the hosts read on the working screens; the
  // role names stay human, not the JWT enum (SUPER_ADMIN would mean nothing at the bar).
  const roleChip =
    claims?.role === 'SUPER_ADMIN' ? 'Súper admin' : claims?.role === 'VENUE_ADMIN' ? 'Admin de sede' : 'Staff';

  return (
    <div className="app-shell">
      <nav className="topbar">
        <BrandMark />
        {isSuperAdmin && (
          <button className="tab-btn" onClick={() => setTab('admin')} aria-current={tab === 'admin' ? 'page' : undefined}>
            <Building2 aria-hidden="true" /> Sedes
          </button>
        )}
        <button className="tab-btn" onClick={() => setTab('queue')} aria-current={tab === 'queue' ? 'page' : undefined}>
          <ListMusic aria-hidden="true" /> La Lista
        </button>
        <button className="tab-btn" onClick={() => setTab('pantallas')} aria-current={tab === 'pantallas' ? 'page' : undefined}>
          <MonitorPlay aria-hidden="true" /> Pantallas
        </button>
        <button className="tab-btn" onClick={() => setTab('musica')} aria-current={tab === 'musica' ? 'page' : undefined}>
          <Music aria-hidden="true" /> Música
        </button>
        <button className="tab-btn" onClick={() => setTab('web')} aria-current={tab === 'web' ? 'page' : undefined}>
          <Globe aria-hidden="true" /> Web
        </button>
        <button className="tab-btn" onClick={() => setTab('clientes')} aria-current={tab === 'clientes' ? 'page' : undefined}>
          <Users aria-hidden="true" /> Clientes
        </button>
        <button className="tab-btn" onClick={() => setTab('redeem')} aria-current={tab === 'redeem' ? 'page' : undefined}>
          <Gift aria-hidden="true" /> Canjes
        </button>
        {activeVenueId && (
          <a className="tab-btn board-link" href={`/board?venue=${activeVenueId}`} target="_blank" rel="noreferrer">
            <Tv aria-hidden="true" /> Tablero TV ↗
          </a>
        )}
        {venues.length > 1 && !claims?.venueId && (
          <select className="venue-select" value={selectedVenueId} onChange={(e) => setSelectedVenueId(e.target.value)}>
            {venues.map((v) => (
              <option key={v.id} value={v.id}>{v.name}</option>
            ))}
          </select>
        )}
        <span style={{ flex: 1 }} />
        <span className="venue-chip">{roleChip}</span>
        <button className="tab-btn" onClick={logout}>
          <LogOut aria-hidden="true" /> Salir
        </button>
      </nav>
      <main>
      {tab === 'admin' && isSuperAdmin ? (
        <AdminPage />
      ) : tab === 'clientes' ? (
        activeVenueId ? (
          <CustomersPage venueId={activeVenueId} canSwitchVenue={isSuperAdmin} />
        ) : (
          <div className="page-note">Cargando la sede…</div>
        )
      ) : tab === 'queue' ? (
        activeVenueId ? (
          <QueueDashboard venueId={activeVenueId} token={token} />
        ) : (
          <div className="page-note">
            Cargando la sede, o todavía no hay ninguna. Usa la pestaña Sedes para crear una.
          </div>
        )
      ) : tab === 'pantallas' ? (
        activeVenueId ? (
          <ScreensPage venueId={activeVenueId} />
        ) : (
          <div className="page-note">Cargando la sede…</div>
        )
      ) : tab === 'musica' ? (
        activeVenueId ? (
          <MusicPage key={activeVenueId} venueId={activeVenueId} />
        ) : (
          <div className="page-note">Cargando la sede…</div>
        )
      ) : tab === 'web' ? (
        activeVenueId ? (
          <WebPage key={activeVenueId} venueId={activeVenueId} />
        ) : (
          <div className="page-note">Cargando la sede…</div>
        )
      ) : (
        <RedeemPage
          venueId={activeVenueId}
          canEdit={claims?.role === 'VENUE_ADMIN' || isSuperAdmin}
        />
      )}
      </main>
    </div>
  );
}

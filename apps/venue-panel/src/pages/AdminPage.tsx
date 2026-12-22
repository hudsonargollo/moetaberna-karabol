import { useEffect, useState } from 'react';
import { api, type CustomerRow, type Venue } from '../lib/api';

const PODIUM = ['🥇', '🥈', '🥉'];

function dayLabel(iso: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

// SUPER_ADMIN console — onboard venues, staff logins, and tables from one screen
// instead of touching the database by hand.
export function AdminPage() {
  const [venues, setVenues] = useState<Venue[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [customerVenueId, setCustomerVenueId] = useState('');
  const [customers, setCustomers] = useState<CustomerRow[] | null>(null);
  const [podium, setPodium] = useState<CustomerRow[]>([]);
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerReload, setCustomerReload] = useState(0);
  const [customerStamp, setCustomerStamp] = useState<Date | null>(null);

  const [venueName, setVenueName] = useState('');
  const [logoUrl, setLogoUrl] = useState('');

  const [staffVenueId, setStaffVenueId] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffRole, setStaffRole] = useState<'VENUE_ADMIN' | 'VENUE_STAFF'>('VENUE_ADMIN');

  const [tableVenueId, setTableVenueId] = useState('');
  const [tableLabel, setTableLabel] = useState('');
  const [newTableQr, setNewTableQr] = useState<{ label: string; pin: string; qrImageDataUrl: string } | null>(null);

  async function refresh() {
    try {
      setVenues(await api.listVenues());
    } catch {
      setError('No se pudieron cargar las sedes');
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  useEffect(() => {
    if (!customerVenueId && venues.length > 0) setCustomerVenueId(venues[0].id);
  }, [venues, customerVenueId]);

  useEffect(() => {
    if (!customerVenueId) return;
    let cancelled = false;
    setCustomers(null);
    api
      .listCustomers(customerVenueId)
      .then((data) => {
        if (cancelled) return;
        setCustomers(data.customers);
        setPodium(data.podium);
        setCustomerStamp(new Date());
      })
      .catch(() => !cancelled && setCustomers([]));
    return () => {
      cancelled = true;
    };
  }, [customerVenueId, customerReload]);

  async function createVenue() {
    setError(null);
    setNotice(null);
    try {
      const venue = await api.createVenue(venueName.trim());
      if (logoUrl.trim()) {
        await api.updateVenueRewardRules(venue.id, { logoUrl: logoUrl.trim() });
      }
      setVenueName('');
      setLogoUrl('');
      setNotice(`Sede "${venue.name}" creada (slug: ${venue.slug})`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la sede');
    }
  }

  async function createStaff() {
    setError(null);
    setNotice(null);
    try {
      const staff = await api.createVenueStaff(staffVenueId, {
        displayName: staffName.trim(),
        email: staffEmail.trim() || undefined,
        password: staffPassword,
        role: staffRole,
      });
      setStaffName('');
      setStaffEmail('');
      setStaffPassword('');
      setNotice(`Acceso creado para ${staff.displayName} (${staff.role}) — la contraseña se pasa aparte.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el acceso del staff');
    }
  }

  async function createTable() {
    setError(null);
    setNotice(null);
    try {
      const table = await api.createVenueTable(tableVenueId, tableLabel.trim());
      setTableLabel('');
      setNewTableQr({ label: table.label, pin: table.pin, qrImageDataUrl: table.qrImageDataUrl });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la mesa');
    }
  }

  return (
    <div className="page page-wide">
      <div className="page-head">
        <div>
          <p className="page-eyebrow">Administración</p>
          <h1>Sedes</h1>
        </div>
      </div>
      {error && <p className="msg-error">{error}</p>}
      {notice && <p className="msg-success">{notice}</p>}

      <div className="card">
        {venues.length === 0 ? (
          <p className="empty-state">Todavía no hay sedes.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Sede</th>
                  <th>Slug</th>
                  <th>Mesas</th>
                  <th>Usuarios</th>
                  <th>POS</th>
                </tr>
              </thead>
              <tbody>
                {venues.map((v) => (
                  <tr key={v.id}>
                    <td style={{ fontWeight: 700 }}>{v.name}</td>
                    <td style={{ fontFamily: 'var(--font-mono)', color: 'var(--ink-soft)' }}>{v.slug}</td>
                    <td>{v._count.tables}</td>
                    <td>{v._count.users}</td>
                    <td>{v.posProvider ?? <span className="empty-state">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="clients-head">
          <div>
            <h2>Clientes</h2>
            <p className="page-sub">
              Quién vino, qué cantó y cuánto le dio el público.
              {customerStamp
                ? ` Actualizado ${String(customerStamp.getHours()).padStart(2, '0')}:${String(
                    customerStamp.getMinutes(),
                  ).padStart(2, '0')}.`
                : ''}
            </p>
          </div>
          <select value={customerVenueId} onChange={(e) => setCustomerVenueId(e.target.value)}>
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
          <input
            placeholder="Buscar por nombre"
            value={customerQuery}
            onChange={(e) => setCustomerQuery(e.target.value)}
          />
          <button className="btn" onClick={() => setCustomerReload((n) => n + 1)}>
            Actualizar
          </button>
        </div>

        {podium.length > 0 && (
          <div className="podium">
            {podium.map((c, i) => (
              <div className={`podium-card ${['gold', 'silver', 'bronze'][i]}`} key={c.userId}>
                <span className="podium-medal">{PODIUM[i]}</span>
                <strong>{c.displayName ?? 'Sin nombre'}</strong>
                <span className="podium-pts">{c.pointsTonight} pts</span>
                <span className="podium-meta">
                  {c.songsTonight} {c.songsTonight === 1 ? 'canción' : 'canciones'} ·{' '}
                  {c.average != null ? `★ ${c.average.toFixed(1)}` : 'sin ★'}
                </span>
              </div>
            ))}
          </div>
        )}

        {customers === null ? (
          <p className="empty-state">Cargando clientes…</p>
        ) : customers.length === 0 ? (
          <p className="empty-state">Todavía nadie ha pasado por esta sede.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Noche</th>
                  <th>Visitas</th>
                  <th>Canciones</th>
                  <th>★ media</th>
                  <th>Votos</th>
                  <th>Puntos hoy</th>
                  <th>Puntos total</th>
                  <th>Última visita</th>
                </tr>
              </thead>
              <tbody>
                {customers
                  .filter((c) => {
                    const q = customerQuery.trim().toLowerCase();
                    if (!q) return true;
                    return (c.displayName ?? '').toLowerCase().includes(q) || (c.phone ?? '').includes(q);
                  })
                  .map((c) => (
                    <tr key={c.userId}>
                      <td style={{ fontWeight: 700 }}>
                        {c.displayName ?? 'Sin nombre'}
                        {c.phone && <span className="client-phone">{c.phone}</span>}
                      </td>
                      <td>{c.visitsTonight > 0 ? <span className="pill pill-live">esta noche</span> : <span className="empty-state">—</span>}</td>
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
                      <td>{c.average != null ? `★ ${c.average.toFixed(1)}` : '—'}</td>
                      <td>{c.votesCast}</td>
                      <td style={{ color: 'var(--gold)', fontWeight: 700 }}>{c.pointsTonight}</td>
                      <td>{c.pointsTotal}</td>
                      <td style={{ fontFamily: 'var(--font-mono)', color: 'var(--ink-soft)' }}>{dayLabel(c.lastSeen)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Nueva sede</h2>
        <div className="field-row">
          <input placeholder="Nombre de la sede" value={venueName} onChange={(e) => setVenueName(e.target.value)} style={{ flex: 1, minWidth: 220 }} />
          <input placeholder="URL del logo" value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} style={{ flex: 1, minWidth: 220 }} />
          <button className="btn" onClick={createVenue} disabled={!venueName.trim()}>
            Crear
          </button>
        </div>
      </div>

      <div className="card">
        <h2>Nuevo acceso del staff</h2>
        <div className="field-grid" style={{ marginBottom: 10 }}>
          <select value={staffVenueId} onChange={(e) => setStaffVenueId(e.target.value)}>
            <option value="">Elige una sede…</option>
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
          <select value={staffRole} onChange={(e) => setStaffRole(e.target.value as 'VENUE_ADMIN' | 'VENUE_STAFF')}>
            <option value="VENUE_ADMIN">Admin de sede</option>
            <option value="VENUE_STAFF">Staff de sede</option>
          </select>
          <input placeholder="Nombre para mostrar" value={staffName} onChange={(e) => setStaffName(e.target.value)} />
          <input placeholder="Correo" value={staffEmail} onChange={(e) => setStaffEmail(e.target.value)} />
          <input
            placeholder="Contraseña"
            type="password"
            value={staffPassword}
            onChange={(e) => setStaffPassword(e.target.value)}
          />
        </div>
        <button className="btn" onClick={createStaff} disabled={!staffVenueId || !staffName.trim() || staffPassword.length < 8}>
          Crear acceso
        </button>
      </div>

      <div className="card">
        <h2>Nueva mesa</h2>
        <div className="field-row">
          <select value={tableVenueId} onChange={(e) => setTableVenueId(e.target.value)}>
            <option value="">Elige una sede…</option>
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
          <input
            placeholder="Nombre de la mesa (ej. Mesa 1)"
            value={tableLabel}
            onChange={(e) => setTableLabel(e.target.value)}
            style={{ flex: 1, minWidth: 180 }}
          />
          <button className="btn" onClick={createTable} disabled={!tableVenueId || !tableLabel.trim()}>
            Crear
          </button>
        </div>

        {newTableQr && (
          <div className="table-qr">
            <img src={newTableQr.qrImageDataUrl} alt={`QR de ${newTableQr.label}`} width={200} height={200} />
            <div>
              <p style={{ fontWeight: 700 }}>{newTableQr.label}</p>
              <p className="empty-state">PIN de respaldo: {newTableQr.pin}</p>
              <p className="empty-state">Imprime este QR para la mesa — aquí no se vuelve a mostrar.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

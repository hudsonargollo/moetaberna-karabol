import { useEffect, useState } from 'react';
import { api, type Venue } from '../lib/api';

// SUPER_ADMIN console — onboard venues, staff logins, and tables from one screen
// instead of touching the database by hand. The client roster lives on its own
// tab now, where the house staff can reach it too.
export function AdminPage() {
  const [venues, setVenues] = useState<Venue[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

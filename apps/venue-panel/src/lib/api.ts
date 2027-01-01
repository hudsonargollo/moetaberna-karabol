import { API_URL } from './config';
import type { PrizeGoal, VoteTally } from '@karaokebo/shared';

/** Turns an api failure into one readable line — the staff endpoints answer
 *  with `{ error: '…' }`, but a proxy hiccup answers with a whole HTML page. */
function describeError(res: Response, raw: string) {
  let detail = raw.trim();
  try {
    const parsed = JSON.parse(detail);
    if (typeof parsed?.error === 'string') detail = parsed.error;
    else if (parsed?.error) detail = JSON.stringify(parsed.error);
  } catch {
    detail = detail.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  if (!detail) detail = res.statusText || 'el servidor no respondió';
  return `${res.status} · ${detail.slice(0, 180)}`;
}

export interface SiteItem {
  id: string;
  day: number | null;
  title: string | null;
  detail: string | null;
  eventDate: string | null;
  /** API path of the picture, or null. */
  image: string | null;
}

export interface SiteContent {
  promos: SiteItem[];
  photos: SiteItem[];
}

export interface PromoInput {
  title: string;
  detail: string | null;
  eventDate: string | null;
  imageUrl?: string | null;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('token');
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  if (!res.ok) throw new Error(describeError(res, await res.text().catch(() => '')));
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export interface RewardRedemption {
  id: string;
  tier: 'BRONZE' | 'SILVER' | 'GOLD';
  discountPercent: number;
  qrCode: string;
  redeemedAt: string | null;
  posDiscountId: string | null;
  user: { displayName: string | null };
}

export interface Canje {
  id: string;
  kind: 'prize' | 'discount';
  label: string;
  customer: string | null;
  spent: number | null;
  unit: 'SONGS' | 'POINTS' | null;
  createdAt: string;
  redeemedAt: string | null;
  deletedAt: string | null;
  deletedBy: string | null;
}

export type Redemption = (RewardRedemption & { kind: 'discount' }) | PrizeRedemption;

export interface PrizeRedemption {
  kind: 'prize';
  id: string;
  qrCode: string;
  prizeName: string;
  redeemedAt: string | null;
  user: { displayName: string | null };
}

export interface PrizeRule {
  id: string;
  name: string;
  goalType: PrizeGoal;
  goalValue: number;
  nightlyLimit: number;
  active: boolean;
}

export interface TierDiscount {
  tier: RewardRedemption['tier'];
  percent: number; // 0: deleted
  minScore: number;
}

export interface PrizeSettings {
  pointsPerSong: number;
  pointsPerVote: number;
  prizeMinSongSeconds: number;
}

export interface Venue {
  id: string;
  name: string;
  slug: string;
  posProvider: string | null;
  createdAt: string;
  _count: { tables: number; users: number };
}

export interface VenueStaff {
  id: string;
  email: string | null;
  phone: string | null;
  displayName: string | null;
  role: 'VENUE_ADMIN' | 'VENUE_STAFF';
}

/** One row of La Lista as the staff editor sees it (api/queue attachEtas shape). */
export interface ManagedEntry {
  id: string;
  venueId: string;
  tableId: string;
  tableLabel?: string;
  requestedById: string | null;
  singerName?: string;
  guestName?: string | null;
  title: string;
  youtubeVideoId: string;
  status: 'PENDING' | 'PLAYING' | 'COMPLETED' | 'SKIPPED';
  mode: 'SOLO' | 'DUO' | 'BATTLE';
  position: number;
  createdAt: string;
  eta?: string;
  votingClosesAt?: string | null;
}

export interface ManagedTable {
  id: string;
  label: string;
  pending: number;
  reservedTonight: number;
}

export interface ManagedSinger {
  id: string;
  displayName: string;
  songs: number;
  pending: number;
}

/** The performance the room is voting on. `/manage` only lists PENDING and
 *  PLAYING rows, so the ballot entry arrives as the raw queue row instead —
 *  singer and table come from their relations, not a flattened label. */
export interface BallotEntry {
  id: string;
  title: string;
  tableId: string;
  table?: { label: string } | null;
  requestedById: string | null;
  requestedBy?: { displayName: string | null } | null;
  guestName?: string | null;
  partnerName?: string | null;
  mode: 'SOLO' | 'DUO' | 'BATTLE';
  status: string;
  votingClosesAt?: string | null;
}

export interface YoutubeResult {
  youtubeVideoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string | null;
}

/** One patron, as the bar's owner reads them: who came, what they sang, what the
 *  room gave them. From GET /venues/:id/customers. */
export interface CustomerRow {
  userId: string;
  displayName: string | null;
  phone: string | null;
  whatsapp: string | null;
  joinedAt: string;
  lastSeen: string | null;
  visitsTonight: number;
  visitsTotal: number;
  songsTonight: number;
  songsTotal: number;
  songsTonightDistinct: number;
  songsTotalDistinct: number;
  pointsTonight: number;
  pointsTotal: number;
  votesCast: number;
  votesReceived: number;
  votesTonight: number;
  turnsScored: number;
  average: number | null;
  averageTonight: number | null;
}

/** The whole record of one patron at one venue, from
 *  GET /venues/:id/customers/:userId — the nights they sat, the songs they sang,
 *  what the room gave them and which canjes are still open. */
export interface CustomerRecord {
  profile: {
    id: string;
    displayName: string | null;
    phone: string | null;
    whatsapp: string | null;
    email: string | null;
    avatar: string | null;
    role: string;
    createdAt: string;
  };
  nights: { date: string; tables: string[]; joins: number }[];
  songs: {
    id: string;
    title: string;
    status: 'PENDING' | 'PLAYING' | 'COMPLETED' | 'SKIPPED';
    mode: 'SOLO' | 'DUO' | 'BATTLE';
    createdAt: string;
    votes: number;
    score: {
      value: number;
      points: number;
      averageVote: number | null;
      voteCount: number;
      tier: 'BRONZE' | 'SILVER' | 'GOLD' | null;
    } | null;
  }[];
  votesCast: number;
  rewards: {
    id: string;
    tier: 'BRONZE' | 'SILVER' | 'GOLD';
    discountPercent: number;
    createdAt: string;
    redeemedAt: string | null;
  }[];
  totals: {
    nights: number;
    joins: number;
    songs: number;
    songsDistinct: number;
    points: number;
    average: number | null;
    best: { points: number; title: string } | null;
    lastNight: string | null;
  };
}

export type ScreenItemKind = 'TEXT' | 'IMAGE' | 'VIDEO' | 'CONCERT';
export type ScreenItemScope = 'PERSISTENT' | 'NIGHT' | 'ONCE';

/** One item for the bar's screens: text/image messages that cycle while the
 *  room votes, and videos that play on the TV when the list is empty. */
export interface ScreenItem {
  id: string;
  venueId: string;
  kind: ScreenItemKind;
  text: string | null;
  imageUrl: string | null;
  videoId: string | null;
  eventDate: string | null;
  durationSec: number;
  scope: ScreenItemScope;
  slot: string | null;
  active: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface ScreenItemInput {
  kind: ScreenItemKind;
  text?: string;
  imageUrl?: string;
  videoId?: string;
  eventDate?: string;
  durationSec?: number;
  scope?: ScreenItemScope;
  active?: boolean;
  sortOrder?: number;
}

/** One break-music track, in the lineup or in a saved playlist. */
export interface PlaylistTrack {
  id: string;
  youtubeVideoId: string;
  title: string;
  artist: string | null;
}

export interface MusicOverview {
  lineup: { tracks: PlaylistTrack[]; currentTrackId: string | null };
  playlists: { id: string; name: string; trackCount: number }[];
  /** weekday (0 = Sunday) -> playlist id */
  days: Record<string, string>;
}

export interface PlaylistDetail {
  id: string;
  name: string;
  tracks: PlaylistTrack[];
}

export type NewTrack = { link: string } | { youtubeVideoId: string; title: string; artist?: string };

const music = (venueId: string, path = '') => `/music/${encodeURIComponent(venueId)}${path}`;
const playlist = (venueId: string, listId: string, path = '') =>
  music(venueId, `/playlists/${encodeURIComponent(listId)}${path}`);

export type ScreenMode = 'karaoke' | 'billboard';

export interface TonightMode {
  mode: ScreenMode;
  automatic: ScreenMode;
  /** Set when staff changed tonight by hand. */
  override: ScreenMode | null;
}

export const api = {
  login: (identifier: string, password: string) =>
    request<{ token: string }>('/auth/login', { method: 'POST', body: JSON.stringify({ identifier, password }) }),
  loginWithGoogle: (code: string, redirectUri: string) =>
    request<{ token: string }>('/auth/google', { method: 'POST', body: JSON.stringify({ code, redirectUri }) }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<void>('/auth/password', { method: 'PATCH', body: JSON.stringify({ currentPassword, newPassword }) }),

  listVenues: () => request<Venue[]>('/venues'),
  listCustomers: (venueId: string) =>
    request<{ customers: CustomerRow[]; podium: CustomerRow[] }>(`/venues/${encodeURIComponent(venueId)}/customers`),
  customerRecord: (venueId: string, userId: string) =>
    request<CustomerRecord>(
      `/venues/${encodeURIComponent(venueId)}/customers/${encodeURIComponent(userId)}`,
    ),
  createVenue: (name: string) => request<Venue>('/venues', { method: 'POST', body: JSON.stringify({ name }) }),
  createVenueStaff: (
    venueId: string,
    payload: { email?: string; phone?: string; password: string; displayName: string; role: 'VENUE_ADMIN' | 'VENUE_STAFF' },
  ) => request<VenueStaff>(`/venues/${venueId}/staff`, { method: 'POST', body: JSON.stringify(payload) }),
  createVenueTable: (venueId: string, label: string) =>
    request<{ id: string; label: string; pin: string; qrToken: string; joinUrl: string; qrImageDataUrl: string }>(
      `/venues/${venueId}/tables`,
      { method: 'POST', body: JSON.stringify({ label }) },
    ),

  getQueue: (venueId: string) => request<unknown[]>(`/queue/${venueId}`),
  // The ballot the room is filling right now, if any.
  openBallot: (venueId: string) =>
    request<{ entry: BallotEntry | null; tally: VoteTally | null }>(`/performances/venue/${venueId}/open`),
  advanceQueue: (venueId: string) => request(`/queue/${venueId}/advance`, { method: 'POST' }),
  completeSong: (venueId: string, queueEntryId: string) =>
    request(`/queue/${venueId}/complete/${queueEntryId}`, { method: 'POST' }),
  skipSong: (venueId: string, queueEntryId: string) =>
    request(`/queue/${venueId}/skip/${queueEntryId}`, { method: 'POST' }),

  // --- staff queue editing (3.2) ---
  manageQueue: (venueId: string) =>
    request<{ entries: ManagedEntry[]; tables: ManagedTable[]; singers: ManagedSinger[] }>(`/queue/${venueId}/manage`),
  searchSongs: (q: string) => request<YoutubeResult[]>(`/youtube/search?q=${encodeURIComponent(q)}`),
  suggestSongs: (q: string) => request<YoutubeResult[]>(`/youtube/search?q=${encodeURIComponent(q)}&suggest=1`),
  addSong: (
    venueId: string,
    payload: {
      tableId: string;
      video: string;
      title: string;
      mode?: 'SOLO' | 'DUO' | 'BATTLE';
      singerName?: string;
      userId?: string;
      head?: boolean;
    },
  ) => request<ManagedEntry>(`/queue/${venueId}/entries`, { method: 'POST', body: JSON.stringify(payload) }),
  editSong: (
    venueId: string,
    queueEntryId: string,
    payload: { title?: string; video?: string; mode?: 'SOLO' | 'DUO' | 'BATTLE'; singerName?: string; userId?: string },
  ) =>
    request<ManagedEntry>(`/queue/${venueId}/entries/${queueEntryId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  removeSong: (venueId: string, queueEntryId: string) =>
    request<ManagedEntry>(`/queue/${venueId}/entries/${queueEntryId}`, { method: 'DELETE' }),
  // The whole pending order, top first — what the drag-and-drop list holds.
  reorderQueue: (venueId: string, order: string[]) =>
    request<{ order: { id: string; position: number }[] }>(`/queue/${venueId}/reorder`, {
      method: 'POST',
      body: JSON.stringify({ order }),
    }),
  assignSong: (
    venueId: string,
    payload: { queueEntryId: string; tableId?: string; userId?: string; singerName?: string },
  ) => request<ManagedEntry>(`/queue/${venueId}/assign`, { method: 'POST', body: JSON.stringify(payload) }),

  verifyReward: (qrCode: string) => request<Redemption>(`/wallet/verify/${encodeURIComponent(qrCode)}`),
  redeemReward: (qrCode: string) => request<Redemption>(`/wallet/redeem/${encodeURIComponent(qrCode)}`, { method: 'POST' }),

  listCanjes: (venueId: string, userId?: string) =>
    request<Canje[]>(`/wallet/venue/${encodeURIComponent(venueId)}/canjes${userId ? `?userId=${encodeURIComponent(userId)}` : ''}`),
  deleteCanje: (canje: Pick<Canje, 'kind' | 'id'>) =>
    request<void>(`/wallet/canjes/${canje.kind}/${encodeURIComponent(canje.id)}`, { method: 'DELETE' }),

  // --- premios: what singing earns, edited by the venue ---
  prizeRules: (venueId: string) =>
    request<{ settings: PrizeSettings; rules: PrizeRule[]; discounts: TierDiscount[] }>(`/prizes/venue/${encodeURIComponent(venueId)}`),
  createPrizeRule: (venueId: string, payload: Omit<PrizeRule, 'id'>) =>
    request<PrizeRule>(`/prizes/venue/${encodeURIComponent(venueId)}/rules`, { method: 'POST', body: JSON.stringify(payload) }),
  updatePrizeRule: (ruleId: string, payload: Partial<Omit<PrizeRule, 'id' | 'goalType'>>) =>
    request<PrizeRule>(`/prizes/rules/${encodeURIComponent(ruleId)}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deletePrizeRule: (ruleId: string) => request<void>(`/prizes/rules/${encodeURIComponent(ruleId)}`, { method: 'DELETE' }),
  offerTierDiscount: (venueId: string, tier: TierDiscount['tier'], offered: boolean) =>
    request<void>(`/prizes/venue/${encodeURIComponent(venueId)}/discounts/${tier}`, { method: 'PATCH', body: JSON.stringify({ offered }) }),
  savePrizeSettings: (venueId: string, payload: PrizeSettings) =>
    request<PrizeSettings>(`/prizes/venue/${encodeURIComponent(venueId)}/settings`, { method: 'PATCH', body: JSON.stringify(payload) }),
  updateVenueRewardRules: (venueId: string, rules: any) =>
    request<Venue>(`/venues/${venueId}/reward-rules`, { method: 'PATCH', body: JSON.stringify(rules) }),

  // --- pantallas (screens) content ---
  listScreenItems: (venueId: string) =>
    request<{ night: string; items: ScreenItem[] }>(`/screen-items/${encodeURIComponent(venueId)}`),
  createScreenItem: (venueId: string, payload: ScreenItemInput) =>
    request<ScreenItem>(`/screen-items/${encodeURIComponent(venueId)}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateScreenItem: (venueId: string, itemId: string, payload: Partial<ScreenItemInput>) =>
    request<ScreenItem>(`/screen-items/${encodeURIComponent(venueId)}/${encodeURIComponent(itemId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  /** Sends a picture or video in chunks and answers with the address to save on the item. */
  uploadScreenMedia: async (venueId: string, file: File, onProgress: (percent: number) => void) => {
    const base = `/screen-items/${encodeURIComponent(venueId)}/media`;
    const { file: name } = await request<{ file: string }>(base, {
      method: 'POST',
      body: JSON.stringify({ type: file.type, size: file.size }),
    });
    const CHUNK = 4 * 1024 * 1024;
    let path = '';
    for (let offset = 0; offset < file.size; offset += CHUNK) {
      const sent = await request<{ path?: string }>(`${base}/${name}?offset=${offset}&size=${file.size}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: file.slice(offset, offset + CHUNK),
      });
      path = sent.path ?? '';
      onProgress(Math.min(100, Math.round(((offset + CHUNK) / file.size) * 100)));
    }
    return path;
  },
  deleteScreenItem: (venueId: string, itemId: string) =>
    request<void>(`/screen-items/${encodeURIComponent(venueId)}/${encodeURIComponent(itemId)}`, {
      method: 'DELETE',
    }),

  // --- web: the public site's Friday/Saturday promos and photos ---
  siteContent: (venueId: string) => request<SiteContent>(`/site/${encodeURIComponent(venueId)}/manage`),
  savePromo: (venueId: string, day: 5 | 6, payload: PromoInput) =>
    request<SiteItem>(`/site/${encodeURIComponent(venueId)}/promo/${day}`, { method: 'PUT', body: JSON.stringify(payload) }),
  addSitePhoto: (venueId: string, imageUrl: string) =>
    request<SiteItem>(`/site/${encodeURIComponent(venueId)}/photos`, { method: 'POST', body: JSON.stringify({ imageUrl }) }),
  deleteSiteItem: (venueId: string, itemId: string) =>
    request<void>(`/site/${encodeURIComponent(venueId)}/items/${encodeURIComponent(itemId)}`, { method: 'DELETE' }),

  // --- música: what the TV plays between singers. listId: a playlist or 'lineup' ---
  musicOverview: (venueId: string) => request<MusicOverview>(music(venueId)),
  searchMusic: (venueId: string, q: string) =>
    request<YoutubeResult[]>(music(venueId, `/search?q=${encodeURIComponent(q)}`)),
  createPlaylist: (venueId: string, name: string, fromLineup = false) =>
    request<{ id: string }>(music(venueId, '/playlists'), { method: 'POST', body: JSON.stringify({ name, fromLineup }) }),
  getPlaylist: (venueId: string, listId: string) => request<PlaylistDetail>(playlist(venueId, listId)),
  renamePlaylist: (venueId: string, listId: string, name: string) =>
    request<void>(playlist(venueId, listId), { method: 'PATCH', body: JSON.stringify({ name }) }),
  deletePlaylist: (venueId: string, listId: string) =>
    request<void>(playlist(venueId, listId), { method: 'DELETE' }),
  loadPlaylist: (venueId: string, listId: string) =>
    request<void>(playlist(venueId, listId, '/load'), { method: 'POST' }),
  addTrack: (venueId: string, listId: string, track: NewTrack) =>
    request<{ added: number }>(playlist(venueId, listId, '/tracks'), { method: 'POST', body: JSON.stringify(track) }),
  removeTrack: (venueId: string, listId: string, trackId: string) =>
    request<void>(playlist(venueId, listId, `/tracks/${encodeURIComponent(trackId)}`), { method: 'DELETE' }),
  orderTracks: (venueId: string, listId: string, order: string[]) =>
    request<void>(playlist(venueId, listId, '/order'), { method: 'PUT', body: JSON.stringify({ order }) }),
  tonightMode: (venueId: string) => request<TonightMode>(`/queue/${encodeURIComponent(venueId)}/mode`),
  setTonightMode: (venueId: string, mode: ScreenMode | null) =>
    request<TonightMode>(`/queue/${encodeURIComponent(venueId)}/mode`, { method: 'PUT', body: JSON.stringify({ mode }) }),
  playTrack: (venueId: string, trackId: string) =>
    request<void>(music(venueId, '/play'), { method: 'POST', body: JSON.stringify({ trackId }) }),
  setPlaylistDay: (venueId: string, day: number, playlistId: string) =>
    request<void>(music(venueId, `/days/${day}`), { method: 'PUT', body: JSON.stringify({ playlistId }) }),
};

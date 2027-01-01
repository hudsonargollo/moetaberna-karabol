import type { PrizeProgress } from '@karaokebo/shared';
import type { VoteTally } from '@karaokebo/shared';
import { API_URL } from './config';
import { authStore } from './authStore';
import { nightCodeStore } from './nightCode';

// The app registers what to do when this phone's login turns out to be dead.
let onSignedOut = () => {};
export const setSignedOutHandler = (handler: () => void) => {
  onSignedOut = handler;
};

async function request<T>(
  path: string,
  options: RequestInit = {},
  meta: { anonymous?: boolean; retried?: boolean; coded?: boolean } = {},
): Promise<T> {
  let token = await authStore.getToken();

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  // A stored token can outlive its user row (cleanup, deleted account): the
  // signature still passes requireAuth, so the route answers 401. Drop the dead
  // session and replay once — but only when a token was actually sent. A guest
  // hitting an account-only route has no session to drop, and clearing would
  // erase the seat they joined tonight.
  if (res.status === 401 && token && !meta.retried && !meta.anonymous && !path.startsWith('/auth/')) {
    await authStore.clear();
    // Without this the screen stays up and every tap fails with "Missing bearer token".
    onSignedOut();
    return request<T>(path, options, { ...meta, retried: true });
  }
  // The first song of the night needs the code on the bar's TV: ask for it, then
  // send the same request again.
  if (res.status === 403 && !meta.coded) {
    const body = (await res.clone().json().catch(() => null)) as { reason?: string; venueId?: string } | null;
    if (body?.reason === 'code' && body.venueId && (await nightCodeStore.ask(body.venueId))) {
      return request<T>(path, options, { ...meta, coded: true });
    }
  }
  if (!res.ok) throw new Error(await describeError(res));
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

// Screens show this string to the patron, and a 502 from the proxy arrives as a
// whole HTML page — keep only the server's own message, or a readable stub.
async function describeError(res: Response): Promise<string> {
  const raw = (await res.text().catch(() => '')).trim();
  let detail = raw;
  try {
    const parsed = JSON.parse(raw);
    detail = typeof parsed?.error === 'string' ? parsed.error : JSON.stringify(parsed?.error ?? '');
  } catch {
    detail = raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  if (!detail) detail = res.statusText || 'no respondió';
  return `${res.status} ${detail.slice(0, 180)}`;
}

export interface YoutubeResult {
  youtubeVideoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string | null;
}

/** A song the venue's own queue asked for in the last 24h, ranked by asks. */
export interface PopularSong {
  youtubeVideoId: string;
  title: string;
  count: number;
}

export interface WalletItem {
  id: string;
  tier: 'BRONZE' | 'SILVER' | 'GOLD';
  discountPercent: number;
  qrCode: string;
  qrImageDataUrl: string;
  redeemedAt: string | null;
  createdAt: string;
}

export interface PrizeClaimItem {
  id: string;
  prizeName: string;
  qrCode: string;
  qrImageDataUrl: string;
  redeemedAt: string | null;
  createdAt: string;
}

export interface PrizeWallet {
  /** Guests see the goal but cannot collect it. */
  needsAccount: boolean;
  progress: PrizeProgress[];
  claims: PrizeClaimItem[];
}

export interface AuthUser {
  id: string;
  role: string;
  displayName: string;
  avatar?: string | null;
}

// One row of the bar's table list, as GET /tables returns it.
export interface TableSummary {
  id: string;
  label: string;
  /** Patrons already checked in at this table since the bar's night began. */
  seatedTonight: number;
  /** Holds booked for the upcoming open-mic night (Wed / Thu). */
  reservedTonight: number;
}

export type PerformanceMode = 'SOLO' | 'DUO' | 'BATTLE';

export interface QueueEntry {
  id: string;
  venueId: string;
  tableId: string;
  /** Who asked for the song: the user id of an account or of a guest. */
  requestedById: string;
  youtubeVideoId: string;
  title: string;
  status: 'PENDING' | 'PLAYING' | 'COMPLETED' | 'SKIPPED';
  mode: PerformanceMode;
  position: number;
  createdAt: string;
  /** The seat, as the bar labels it. Never show `tableId` to a patron. */
  table?: { label: string } | null;
  /** Present on the rows the queue endpoint returns; absent on the open ballot. */
  tableLabel?: string;
  singerName?: string;
  /** The patron's own photo, when they added one. Null means the tile shows initials. */
  singerAvatar?: string | null;
  /** The open ballot endpoint carries the singer here instead of `singerName`. */
  requestedBy?: { displayName: string | null; avatar?: string | null } | null;
  votingClosesAt?: string | null;
  /** The second singer of a duet or battle. */
  partnerId?: string | null;
  partnerName?: string | null;
  /** On the open ballot: whoever asked for the song, without the partner. */
  leadName?: string;
}

/** Someone in the bar tonight who can be asked to sing. */
export interface Person {
  userId: string;
  name: string;
  avatar: string | null;
  tableLabel: string;
  online: boolean;
}

export interface Invite {
  id: string;
  mode: 'DUO' | 'BATTLE';
  title: string;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED' | 'EXPIRED';
  /** True when it waits for this patron's answer. */
  incoming: boolean;
  name: string;
  expiresAt: string;
}

export interface OpenPerformance {
  entry: QueueEntry | null;
  tally: VoteTally | null;
  myVote: number | null;
  isMine?: boolean;
}

export interface UserStats {
  songsCompleted: number;
  averageScore: number | null;
}

export interface LeaderboardRow {
  userId: string;
  displayName: string | null;
  points: number;
  songs: number;
  votes: number;
  average: number | null;
}

export type ScreenItemKind = 'TEXT' | 'IMAGE' | 'VIDEO';
export type ScreenItemScope = 'PERSISTENT' | 'NIGHT' | 'ONCE';

/** One of the bar's screens messages, as the phones cycle them while the vote is open. */
export interface ScreenItem {
  id: string;
  kind: ScreenItemKind;
  text: string | null;
  imageUrl: string | null;
  videoId: string | null;
  durationSec: number;
  scope: ScreenItemScope;
}

export const api = {
  // Moe Taberna quick join: name-only patron signup (no password / Google).
  quickJoin: (displayName: string) =>
    request<{ token: string; user: AuthUser; isNewUser: boolean }>('/auth/quick-join', {
      method: 'POST',
      body: JSON.stringify({ displayName }),
    }),

  // Correct the name the TV board prints without leaving the account behind.
  rename: (displayName: string) =>
    request<{ user: AuthUser }>('/auth/name', {
      method: 'PATCH',
      body: JSON.stringify({ displayName }),
    }),

  google: (code: string, redirectUri: string) =>
    request<{ token: string; user: AuthUser; isNewUser: boolean }>('/auth/google', {
      method: 'POST',
      body: JSON.stringify({ code, redirectUri }),
    }),

  login: (identifier: string, password: string) =>
    request<{ token: string; user: AuthUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    }),

  register: (displayName: string, email: string, password: string) =>
    request<{ token: string; user: AuthUser }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ displayName, email, password }),
    }),

  joinTable: (venueSlug: string, credentials: { pin: string } | { qrToken: string } | { tableId: string }) =>
    request<{ tableId: string; venueId: string; label: string }>('/tables/join', {
      method: 'POST',
      body: JSON.stringify({ venueSlug, ...credentials }),
    }),

  // Where these credentials would seat this patron, without seating them — so the
  // wizard can ask before it moves someone who already owns a table tonight.
  previewTable: (venueSlug: string, credentials: { pin: string } | { qrToken: string } | { tableId: string }) =>
    request<{ tableId: string; venueId: string; label: string }>('/tables/preview', {
      method: 'POST',
      body: JSON.stringify({ venueSlug, ...credentials }),
    }),

  // Public table list. Asked anonymously on purpose: browsing which tables a bar
  // has should not mint a guest account before the patron picks one.
  listTables: (venueSlug: string) =>
    request<{ venueId: string; venueName: string; night: string; tables: TableSummary[] }>(
      `/tables?venueSlug=${encodeURIComponent(venueSlug)}`,
      {},
      { anonymous: true },
    ),

  // Who greets this visitor. Anonymous + asked on the welcome step only: the
  // api hands the door over to the other owner on the next call, so the whole
  // room sees them in turn rather than each phone keeping its own count.
  host: (venueSlug: string) =>
    request<{ host: 'eliana' | 'elpirata'; turn: number | null }>(
      `/tables/host?venueSlug=${encodeURIComponent(venueSlug)}`,
      {},
      { anonymous: true },
    ),

  searchYoutube: (q: string) => request<YoutubeResult[]>(`/youtube/search?q=${encodeURIComponent(q)}`),
  /** While typing: saved songs only, so a half-written word never spends a YouTube search. */
  suggestSongs: (q: string) => request<YoutubeResult[]>(`/youtube/search?q=${encodeURIComponent(q)}&suggest=1`),

  queueSong: (payload: { venueId: string; tableId: string; youtubeVideoId: string; title: string; singerName?: string; mode: PerformanceMode }) =>
    request<QueueEntry>('/queue', { method: 'POST', body: JSON.stringify(payload) }),

  confirmNightCode: (venueId: string, code: string) =>
    request<void>('/night-code', { method: 'POST', body: JSON.stringify({ venueId, code }) }),

  getTonight: (venue: string) =>
    request<{ mode: 'karaoke' | 'billboard' }>(`/queue/tonight?venue=${encodeURIComponent(venue)}`),

  getQueue: (venueId: string) => request<QueueEntry[]>(`/queue/${venueId}`),

  // What this bar's patrons actually asked for tonight — feeds "Más cantadas hoy".
  getPopular: (venueId: string) =>
    request<PopularSong[]>(`/queue/${venueId}/popular`, {}, { anonymous: true }),

  // Mobile-driven: the performer's own device marks their entry complete
  // and the server auto-advances to the next table — no venue-panel click
  // needed for the common case.
  finishSong: (venueId: string, queueEntryId: string) =>
    request<{ completed: QueueEntry; next: QueueEntry | null }>(`/queue/${venueId}/finish/${queueEntryId}`, {
      method: 'POST',
    }),

  // Duets and battles
  getPeople: (venueId: string) => request<Person[]>(`/invites/people/${venueId}`),
  getInvites: (venueId: string) => request<Invite[]>(`/invites/mine/${venueId}`),
  invite: (payload: { venueId: string; tableId: string; toId: string; mode: 'DUO' | 'BATTLE'; youtubeVideoId: string; title: string; singerName?: string }) =>
    request<{ id: string }>('/invites', { method: 'POST', body: JSON.stringify(payload) }),
  acceptInvite: (id: string) => request<QueueEntry>(`/invites/${id}/accept`, { method: 'POST' }),
  declineInvite: (id: string) => request<void>(`/invites/${id}/decline`, { method: 'POST' }),

  // 3.4 Peer voting
  getOpenPerformance: (venueId: string) => request<OpenPerformance>(`/performances/venue/${venueId}/open`),
  getTally: (queueEntryId: string) => request<VoteTally>(`/performances/${queueEntryId}/tally`),
  castVote: (queueEntryId: string, value: number) =>
    request<VoteTally>(`/performances/${queueEntryId}/vote`, { method: 'POST', body: JSON.stringify({ value }) }),

  getWallet: () => request<WalletItem[]>('/wallet'),
  getPrizes: (venueId?: string) =>
    request<PrizeWallet>(`/wallet/prizes${venueId ? `?venueId=${encodeURIComponent(venueId)}` : ''}`),

  getMyStats: () => request<UserStats>('/users/me/stats'),

  // The face the TV board prints next to the name. The server keeps it, so a
  // different phone sees the same photo; null clears it back to initials.
  me: () =>
    request<{ id: string; displayName: string | null; avatar: string | null; needsWhatsapp?: boolean }>('/users/me'),
  setAvatar: (avatar: string | null) =>
    request<{ ok: boolean; bytes: number }>('/users/me/avatar', { method: 'PATCH', body: JSON.stringify({ avatar }) }),

  // The line the bar reaches the patron on, asked once right after signup.
  setWhatsapp: (whatsapp: string | null) =>
    request<{ ok: boolean; whatsapp: string | null }>('/users/me/whatsapp', {
      method: 'PATCH',
      body: JSON.stringify({ whatsapp }),
    }),

  getLeaderboard: (venueId: string, scope: 'tonight' | 'all' = 'tonight') =>
    request<{ scope: string; ranking: LeaderboardRow[] }>(`/venues/${venueId}/leaderboard?scope=${scope}`),

  // The messages the bar rotates on the screens while the vote is open.
  getActiveScreenItems: (venueId: string) =>
    request<{ night: string; items: ScreenItem[] }>(`/screen-items/${encodeURIComponent(venueId)}/active`),
};

import type { VoteTally } from '@karaokebo/shared';
import { API_URL } from './config';
import { authStore } from './authStore';

async function request<T>(path: string, options: RequestInit = {}, meta: { anonymous?: boolean } = {}): Promise<T> {
  let token = await authStore.getToken();
  if (!token && !meta.anonymous && !path.startsWith('/auth/')) {
    try {
      // Safety net for unauthenticated calls: mint a name-only guest via the
      // open-mic quick-join endpoint (no password, no email).
      const guestName = `Cantante ${Math.floor(Math.random() * 900 + 100)}`;
      const res = await fetch(`${API_URL}/auth/quick-join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: guestName }),
      });
      if (res.ok) {
        const data = await res.json();
        await authStore.setToken(data.token);
        await authStore.setUser(data.user);
        token = data.token;
      }
    } catch (e) {
      console.warn('Auto guest registration failed:', e);
    }
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export interface YoutubeResult {
  youtubeVideoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string | null;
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

export interface AuthUser {
  id: string;
  role: string;
  displayName: string;
}

// One row of the bar's table list, as GET /tables returns it.
export interface TableSummary {
  id: string;
  label: string;
  /** Patrons already checked in at this table since the bar's midnight. */
  seatedTonight: number;
  /** Holds booked for the upcoming open-mic night (Wed / Thu). */
  reservedTonight: number;
}

export type PerformanceMode = 'SOLO' | 'DUO' | 'BATTLE';

export interface QueueEntry {
  id: string;
  venueId: string;
  tableId: string;
  youtubeVideoId: string;
  title: string;
  status: 'PENDING' | 'PLAYING' | 'COMPLETED' | 'SKIPPED';
  mode: PerformanceMode;
  position: number;
  createdAt: string;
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
}

export const api = {
  // Moe Taberna quick join: name-only patron signup (no password / Google).
  quickJoin: (displayName: string) =>
    request<{ token: string; user: AuthUser; isNewUser: boolean }>('/auth/quick-join', {
      method: 'POST',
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

  // Public table list. Asked anonymously on purpose: browsing which tables a bar
  // has should not mint a guest account before the patron picks one.
  listTables: (venueSlug: string) =>
    request<{ venueId: string; venueName: string; night: string; tables: TableSummary[] }>(
      `/tables?venueSlug=${encodeURIComponent(venueSlug)}`,
      {},
      { anonymous: true },
    ),

  searchYoutube: (q: string) => request<YoutubeResult[]>(`/youtube/search?q=${encodeURIComponent(q)}`),

  queueSong: (payload: { venueId: string; tableId: string; youtubeVideoId: string; title: string; singerName?: string; mode: PerformanceMode }) =>
    request<QueueEntry>('/queue', { method: 'POST', body: JSON.stringify(payload) }),

  getQueue: (venueId: string) => request<QueueEntry[]>(`/queue/${venueId}`),

  // Mobile-driven: the performer's own device marks their entry complete
  // and the server auto-advances to the next table — no venue-panel click
  // needed for the common case.
  finishSong: (venueId: string, queueEntryId: string) =>
    request<{ completed: QueueEntry; next: QueueEntry | null }>(`/queue/${venueId}/finish/${queueEntryId}`, {
      method: 'POST',
    }),

  // 3.4 Peer voting
  getOpenPerformance: (venueId: string) => request<OpenPerformance>(`/performances/venue/${venueId}/open`),
  getTally: (queueEntryId: string) => request<VoteTally>(`/performances/${queueEntryId}/tally`),
  castVote: (queueEntryId: string, value: number) =>
    request<VoteTally>(`/performances/${queueEntryId}/vote`, { method: 'POST', body: JSON.stringify({ value }) }),

  getWallet: () => request<WalletItem[]>('/wallet'),

  getMyStats: () => request<UserStats>('/users/me/stats'),

  getLeaderboard: (venueId: string) => request<LeaderboardRow[]>(`/venues/${venueId}/leaderboard`),
};

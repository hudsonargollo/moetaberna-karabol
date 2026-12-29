import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AuthUser } from './api';

const TOKEN_KEY = 'karaokebo:token';
const USER_KEY = 'karaokebo:user';
const AVATAR_KEY = 'karaokebo:avatar';
const TABLE_KEY = 'karaokebo:table';
const ENTRY_KEY = 'karaokebo:entry';
// A guest is no account, but their name still belongs on the screen: the queue
// entry carries it, and this is what greets them when they land on Home.
const GUEST_KEY = 'karaokebo:guest';

export type StoredTable = { venueId: string; tableId: string; label: string; night?: string };

// The bar's night turns over at 06:00 La Paz (UTC-4), the same line the server
// draws, so yesterday's seat never passes for tonight's.
const barNight = () => new Date(Date.now() - 10 * 60 * 60 * 1000).toISOString().slice(0, 10);

export const authStore = {
  getToken: () => AsyncStorage.getItem(TOKEN_KEY),
  setToken: (token: string) => AsyncStorage.setItem(TOKEN_KEY, token),
  getUser: async (): Promise<AuthUser | null> => {
    const raw = await AsyncStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  },
  setUser: (user: AuthUser) => AsyncStorage.setItem(USER_KEY, JSON.stringify(user)),
  getGuestName: () => AsyncStorage.getItem(GUEST_KEY),
  setGuestName: (name: string) => AsyncStorage.setItem(GUEST_KEY, name),
  // The photo itself lives on the user row so the TV board can print it; this is
  // only the copy the app paints before that round trip comes back.
  getAvatar: () => AsyncStorage.getItem(AVATAR_KEY),
  setAvatar: (avatar: string | null) =>
    avatar === null ? AsyncStorage.removeItem(AVATAR_KEY) : AsyncStorage.setItem(AVATAR_KEY, avatar),
  // A table is this person's seat for the whole night. It survives a reload, and
  // expires with the night.
  getTable: async (): Promise<StoredTable | null> => {
    const raw = await AsyncStorage.getItem(TABLE_KEY);
    const table = raw ? (JSON.parse(raw) as StoredTable) : null;
    return table?.night === barNight() ? table : null;
  },
  setTable: (table: StoredTable) => AsyncStorage.setItem(TABLE_KEY, JSON.stringify({ ...table, night: barNight() })),
  clearTable: () => AsyncStorage.removeItem(TABLE_KEY),
  // A table QR seats the patron with ?slug=…/?qr=…, but a Google round trip comes back
  // on the fixed redirect URI and cannot carry them. The arrival is held here until the
  // browser lands and re-attached before any screen reads the address.
  stashEntry: (search: string) => AsyncStorage.setItem(ENTRY_KEY, search),
  takeEntry: async (): Promise<string | null> => {
    const raw = await AsyncStorage.getItem(ENTRY_KEY);
    if (raw) await AsyncStorage.removeItem(ENTRY_KEY);
    return raw;
  },
  clear: () => AsyncStorage.multiRemove([TOKEN_KEY, USER_KEY, AVATAR_KEY, TABLE_KEY, ENTRY_KEY, GUEST_KEY]),
};

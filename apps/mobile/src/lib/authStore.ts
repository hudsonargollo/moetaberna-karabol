import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AuthUser } from './api';

const TOKEN_KEY = 'karaokebo:token';
const USER_KEY = 'karaokebo:user';
const CREW_KEY = 'karaokebo:crew';
const TABLE_KEY = 'karaokebo:table';
const ENTRY_KEY = 'karaokebo:entry';

export type StoredTable = { venueId: string; tableId: string; label: string };

export const authStore = {
  getToken: () => AsyncStorage.getItem(TOKEN_KEY),
  setToken: (token: string) => AsyncStorage.setItem(TOKEN_KEY, token),
  getUser: async (): Promise<AuthUser | null> => {
    const raw = await AsyncStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  },
  setUser: (user: AuthUser) => AsyncStorage.setItem(USER_KEY, JSON.stringify(user)),
  // Crew pick has no backend field yet — stored locally like the profile
  // bio, and read back to pick the mascot shown around the app.
  getCrew: () => AsyncStorage.getItem(CREW_KEY),
  setCrew: (crewId: string) => AsyncStorage.setItem(CREW_KEY, crewId),
  // A table is this person's seat for the whole night, and until now it lived
  // only in navigation params — so a reload walked them back through the wizard
  // to ask for another song. On the phone, the seat survives the reload.
  getTable: async (): Promise<StoredTable | null> => {
    const raw = await AsyncStorage.getItem(TABLE_KEY);
    return raw ? (JSON.parse(raw) as StoredTable) : null;
  },
  setTable: (table: StoredTable) => AsyncStorage.setItem(TABLE_KEY, JSON.stringify(table)),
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
  clear: () => AsyncStorage.multiRemove([TOKEN_KEY, USER_KEY, CREW_KEY, TABLE_KEY, ENTRY_KEY]),
};

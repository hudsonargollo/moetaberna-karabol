import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../App';
import { api } from './api';
import { authStore } from './authStore';
import { VENUE_SLUG } from './config';

type Nav = NativeStackNavigationProp<RootStackParamList, keyof RootStackParamList>;

const status = (err: unknown) => (err instanceof Error ? err.message : '');

/**
 * The one door into the show: a session (Google, or a guest's name), then the
 * WhatsApp an account needs, then a table. Nothing past this is reachable without
 * all three.
 */
export async function enterShow(navigation: Nav) {
  if (!(await authStore.getToken())) return navigation.replace('Auth');
  // A dead session is dropped by the api client; an offline phone keeps its own.
  const me = await api.me().catch(() => null);
  if (!me && !(await authStore.getToken())) return navigation.replace('Auth');
  if (me?.needsWhatsapp) return navigation.replace('WhatsApp');

  const search = typeof window !== 'undefined' ? window.location?.search ?? '' : '';
  const table = await authStore.getTable();
  // No seat yet, or a table QR / PIN that TableJoin has to honor (or ask about).
  if (!table || /[?&](qr|pin)=/.test(search)) return navigation.replace('TableJoin');
  try {
    // Re-sent on every entry: the server's record of the seat is what lets them vote.
    await api.joinTable(VENUE_SLUG, { tableId: table.tableId });
  } catch (err) {
    if (status(err).startsWith('404')) {
      await authStore.clearTable();
      return navigation.replace('TableJoin');
    }
  }
  // Re-seating can be what finds out the login is dead.
  if (!(await authStore.getToken())) return navigation.replace('Auth');
  return navigation.replace('Home', { venueId: table.venueId, tableId: table.tableId });
}

/** True when the server refused because it has no seat for this person tonight. */
export const needsSeat = (err: unknown) => status(err).startsWith('403') && /tu mesa|a una mesa/.test(status(err));

/** Runs a seated-only call; if the server lost the seat this phone holds, sends it again and retries once. */
export async function withSeat<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    const table = needsSeat(err) ? await authStore.getTable() : null;
    if (!table) throw err;
    await api.joinTable(VENUE_SLUG, { tableId: table.tableId });
    return call();
  }
}

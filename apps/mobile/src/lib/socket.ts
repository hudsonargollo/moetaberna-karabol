import { io, type Socket } from 'socket.io-client';
import { SocketEvent } from '@karaokebo/shared';
import { API_URL } from './config';

let socket: Socket | null = null;
let socketToken: string | null = null;

// Room membership belongs to the socket, and a reconnect mints a new socket id —
// so a phone that drops Wi-Fi for a second comes back in zero rooms and stops
// receiving VOTE_OPEN for the rest of the night. Every venue this device joined
// is replayed on each connect.
const joinedVenues = new Set<string>();

export function getSocket(token: string): Socket {
  if (socket && socketToken === token) return socket;
  // A different token means a different person: the old handshake would keep
  // authenticating as the previous session.
  if (socket) socket.close();
  socketToken = token;

  // Derive the socket origin from the configured API base (strip the /api suffix)
  // so it always follows the environment instead of a hard-coded host.
  const origin = API_URL.replace(/\/api\/?$/, '');
  const next = io(origin, { path: '/api/socket.io', auth: { token } });
  next.on('connect', () => {
    joinedVenues.forEach((venueId) => next.emit(SocketEvent.QUEUE_JOIN, venueId));
  });
  socket = next;
  return socket;
}

/** Joins the venue room now, or as soon as the connection is up. */
export function joinVenue(token: string, venueId: string): Socket {
  const s = getSocket(token);
  joinedVenues.add(venueId);
  if (s.connected) s.emit(SocketEvent.QUEUE_JOIN, venueId);
  return s;
}

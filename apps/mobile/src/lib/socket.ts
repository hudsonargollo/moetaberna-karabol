import { io, type Socket } from 'socket.io-client';
import { API_URL } from './config';

let socket: Socket | null = null;

export function getSocket(token: string): Socket {
  if (socket?.connected) return socket;
  // Derive the socket origin from the configured API base (strip the /api suffix)
  // so it always follows the environment instead of a hard-coded host.
  const origin = API_URL.replace(/\/api\/?$/, '');
  socket = io(origin, {
    path: '/api/socket.io',
    auth: { token },
  });
  return socket;
}

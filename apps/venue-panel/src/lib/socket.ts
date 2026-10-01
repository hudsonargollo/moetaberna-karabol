import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;

export function getSocket(token: string): Socket {
  if (socket) return socket;
  const origin = typeof window !== 'undefined' && window.location.origin
    ? window.location.origin
    : 'https://karabol.clubemkt.online';
  socket = io(origin, {
    path: '/api/socket.io',
    auth: { token },
  });
  return socket;
}

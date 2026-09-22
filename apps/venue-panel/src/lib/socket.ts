import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;

export function getSocket(token: string): Socket {
  if (socket) return socket;
  socket = io('https://karabol.clubemkt.online', {
    path: '/api/socket.io',
    auth: { token },
  });
  return socket;
}

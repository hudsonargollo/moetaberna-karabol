import { io, type Socket } from 'socket.io-client';
import { API_URL } from './config';

let socket: Socket | null = null;

export function getSocket(token: string): Socket {
  if (socket?.connected) return socket;
  socket = io('https://karabol.clubemkt.online', {
    path: '/api/socket.io',
    auth: { token },
  });
  return socket;
}

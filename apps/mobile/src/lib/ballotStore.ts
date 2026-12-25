import { useSyncExternalStore } from 'react';
import { SocketEvent } from '@karaokebo/shared';
import { api, type OpenPerformance } from './api';
import { authStore } from './authStore';
import { getSocket, joinVenue } from './socket';

// The ballot belongs to the room, not to one screen. Until now only QueueScreen
// asked for it, and a patron sitting on Home never learned a song had ended —
// which is why a whole night produced zero votes. This store is the single owner
// of that state: every tab reads it, and it opens the ballot on its own.

const POLL_MS = 4000;

export type BallotSnapshot = {
  open: OpenPerformance | null;
  secondsLeft: number;
  venueId: string | null;
  tableId: string | null;
};

let state: BallotSnapshot = { open: null, secondsLeft: 0, venueId: null, tableId: null };
const subscribers = new Set<() => void>();

let pollTimer: ReturnType<typeof setInterval> | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let listening: ReturnType<typeof getSocket> | null = null;
let distracted = false;
// One auto-open per ballot: dismissing the screen must not yank them back.
let handledEntryId: string | null = null;
let onBallot: ((args: { venueId: string; tableId: string }) => void) | null = null;

function emit() {
  state = { ...state };
  subscribers.forEach((fn) => fn());
}

function secondsLeftOf(open: OpenPerformance | null): number {
  const closes = open?.entry?.votingClosesAt;
  if (!closes) return 0;
  return Math.max(0, Math.round((new Date(closes).getTime() - Date.now()) / 1000));
}

function applyOpen(open: OpenPerformance | null) {
  const entry = open && open.entry && open.entry.status !== 'PLAYING' ? open : null;
  state = { ...state, open: entry, secondsLeft: secondsLeftOf(entry) };
  emit();
  if (entry?.entry) maybeAutoOpen(entry);
  runTicks();
}

function maybeAutoOpen(open: OpenPerformance) {
  const entryId = open.entry?.id;
  if (!entryId || !state.venueId || !state.tableId) return;
  // Their own song: the room votes on them, and the screen would only say so.
  if (open.isMine) {
    handledEntryId = entryId;
    return;
  }
  // A ballot already cast has nothing left to do but sit in the strip.
  if (open.myVote != null) {
    handledEntryId = entryId;
    return;
  }
  if (distracted || handledEntryId === entryId) return;
  handledEntryId = entryId;
  onBallot?.({ venueId: state.venueId, tableId: state.tableId });
}

function runTicks() {
  const openLive = !!state.open?.entry?.votingClosesAt && state.secondsLeft > 0;
  if (openLive && !tickTimer) {
    tickTimer = setInterval(() => {
      state = { ...state, secondsLeft: secondsLeftOf(state.open) };
      if (state.secondsLeft <= 0) refresh();
      else emit();
    }, 1000);
  } else if (!openLive && tickTimer) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
}

function refresh() {
  if (!state.venueId) return Promise.resolve();
  return api
    .getOpenPerformance(state.venueId)
    .then(applyOpen)
    .catch(() => {});
}

export const ballotStore = {
  /** App hands over its navigator so a ballot can open itself from any screen. */
  setNavigator(fn: (args: { venueId: string; tableId: string }) => void) {
    onBallot = fn;
  },
  /** Called by every tab screen: starts the watch and says where the patron is. */
  focus(venueId: string, tableId: string) {
    const moved = venueId !== state.venueId;
    state = { ...state, venueId, tableId };
    if (moved) handledEntryId = null;
    authStore
      .getToken()
      .then((token) => {
        // A guest has no vote to cast and no ballot to open: the polling below
        // would just hammer account-only routes with 401s.
        if (!token) return;
        if (!pollTimer) {
          refresh();
          pollTimer = setInterval(refresh, POLL_MS);
        }
        const socket = joinVenue(token, venueId);
        if (listening === socket) return;
        listening = socket;
        socket.on(SocketEvent.VOTE_OPEN, refresh);
        socket.on(SocketEvent.VOTE_FINAL, refresh);
        socket.on(SocketEvent.VOTE_UPDATE, refresh);
        socket.on(SocketEvent.NOW_PLAYING, refresh);
        socket.on(SocketEvent.QUEUE_STATE, refresh);
      })
      .catch(() => {});
  },
  /** A patron mid song-picker is busy: the ballot waits, then opens on its own. */
  setDistracted(value: boolean) {
    distracted = value;
    if (!value) refresh();
  },
  refresh,
  stop() {
    if (pollTimer) clearInterval(pollTimer);
    if (tickTimer) clearInterval(tickTimer);
    pollTimer = null;
    tickTimer = null;
    if (listening) {
      [SocketEvent.VOTE_OPEN, SocketEvent.VOTE_FINAL, SocketEvent.VOTE_UPDATE, SocketEvent.NOW_PLAYING, SocketEvent.QUEUE_STATE].forEach(
        (ev) => listening?.off(ev, refresh),
      );
      listening = null;
    }
    handledEntryId = null;
    state = { open: null, secondsLeft: 0, venueId: null, tableId: null };
    emit();
  },
};

export function useBallot(): BallotSnapshot {
  return useSyncExternalStore(
    (fn) => {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
    () => state,
  );
}

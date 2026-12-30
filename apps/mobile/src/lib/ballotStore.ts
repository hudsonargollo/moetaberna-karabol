import { useSyncExternalStore } from 'react';
import { SocketEvent, cleanSongTitle } from '@karaokebo/shared';
import { api, type Invite, type OpenPerformance, type QueueEntry } from './api';
import { authStore } from './authStore';
import { getSocket, joinVenue } from './socket';
import { buzz, notify } from './toasts';

// What is happening in the room that concerns this patron, on any screen: the
// open ballot, invites to sing together or to battle, and their own turn. One
// watch for the whole app, so nothing depends on which screen is up.

const POLL_MS = 4000;

export type BallotSnapshot = {
  open: OpenPerformance | null;
  secondsLeft: number;
  venueId: string | null;
  tableId: string | null;
  userId: string | null;
  invites: Invite[];
  queue: QueueEntry[];
  /** The ballot whose pop-up this patron closed. */
  dismissedId: string | null;
};

const EMPTY: BallotSnapshot = {
  open: null,
  secondsLeft: 0,
  venueId: null,
  tableId: null,
  userId: null,
  invites: [],
  queue: [],
  dismissedId: null,
};

let state: BallotSnapshot = EMPTY;
const subscribers = new Set<() => void>();

let pollTimer: ReturnType<typeof setInterval> | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let listening: ReturnType<typeof getSocket> | null = null;
let latest = 0;
// What was already seen, so only news is announced. Null until the first answer:
// opening the app must not replay the night.
let seenInvites: Map<string, string> | null = null;
let seenTurns: { playing: string | null; next: string | null } | null = null;
let seenBallot: string | null = null;
let go: { myTurn: (entry: QueueEntry) => void } | null = null;

function emit(patch: Partial<BallotSnapshot>) {
  state = { ...state, ...patch };
  subscribers.forEach((fn) => fn());
}

function secondsLeftOf(open: OpenPerformance | null): number {
  const closes = open?.entry?.votingClosesAt;
  if (!closes) return 0;
  return Math.max(0, Math.round((new Date(closes).getTime() - Date.now()) / 1000));
}

export const isSinger = (entry: QueueEntry, userId: string | null) =>
  !!userId && (entry.requestedById === userId || entry.partnerId === userId);

function applyOpen(raw: OpenPerformance) {
  const open = raw.entry && raw.entry.status !== 'PLAYING' ? raw : null;
  emit({ open, secondsLeft: secondsLeftOf(open) });
  const id = open?.entry?.id;
  if (id && id !== seenBallot) {
    seenBallot = id;
    if (open.isMine) notify({ title: 'El público te está votando 🎤', body: `«${cleanSongTitle(open.entry!.title)}»`, tone: 'cyan' });
    else if (open.myVote == null) buzz([80, 60, 80]);
  }
  runTicks();
}

function applyInvites(invites: Invite[]) {
  if (seenInvites) {
    for (const invite of invites) {
      const before = seenInvites.get(invite.id);
      if (invite.incoming) {
        if (!before && invite.status === 'PENDING') buzz([80, 60, 80]);
      } else if (before === 'PENDING' && invite.status !== 'PENDING') {
        if (invite.status === 'ACCEPTED') {
          notify({ title: `¡${invite.name} aceptó! 🎤`, body: `«${invite.title}» ya está en la lista`, tone: 'gold' });
        } else if (invite.status === 'DECLINED') {
          notify({ title: `${invite.name} dijo que no esta vez`, tone: 'magenta' });
        } else if (invite.status === 'EXPIRED') {
          notify({ title: `${invite.name} no respondió`, body: 'La invitación venció', tone: 'magenta' });
        }
      }
    }
  }
  seenInvites = new Map(invites.map((i) => [i.id, i.status]));
  emit({ invites });
}

function applyQueue(queue: QueueEntry[]) {
  const me = state.userId;
  const playing = queue.find((e) => e.status === 'PLAYING');
  const first = queue.find((e) => e.status === 'PENDING');
  const turns = {
    playing: playing && isSinger(playing, me) ? playing.id : null,
    next: first && isSinger(first, me) ? first.id : null,
  };
  if (seenTurns) {
    if (turns.playing && turns.playing !== seenTurns.playing) {
      buzz([200, 100, 200]);
      notify({
        title: '🎤 ¡Te toca cantar!',
        body: `«${cleanSongTitle(playing!.title)}»`,
        tone: 'gold',
        action: { label: 'ABRIR', run: () => go?.myTurn(playing!) },
      });
    } else if (turns.next && turns.next !== seenTurns.next && playing) {
      notify({ title: 'Eres el siguiente', body: `Prepárate: «${cleanSongTitle(first!.title)}»`, tone: 'gold' });
    }
  }
  seenTurns = turns;
  emit({ queue });
}

function runTicks() {
  const live = !!state.open?.entry?.votingClosesAt && state.secondsLeft > 0;
  if (live && !tickTimer) {
    tickTimer = setInterval(() => {
      const secondsLeft = secondsLeftOf(state.open);
      emit({ secondsLeft });
      if (secondsLeft <= 0) refresh();
    }, 1000);
  } else if (!live && tickTimer) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
}

function onFinal(payload: { queueEntryId: string; battle?: { winner: string | null; lead: { name: string; votes: number }; rival: { name: string; votes: number } } | null }) {
  const battle = payload.battle;
  if (battle && battle.lead.votes + battle.rival.votes > 0) {
    notify({
      title: battle.winner ? `🏆 ${battle.winner} gana la batalla` : '🤝 Batalla empatada',
      body: `${battle.lead.name} ${battle.lead.votes} — ${battle.rival.votes} ${battle.rival.name}`,
      tone: 'magenta',
    });
  }
  refresh();
}

function listen(token: string, venueId: string) {
  const socket = joinVenue(token, venueId);
  if (listening === socket) return;
  listening = socket;
  [SocketEvent.VOTE_OPEN, SocketEvent.VOTE_UPDATE, SocketEvent.NOW_PLAYING, SocketEvent.QUEUE_STATE, SocketEvent.INVITE].forEach((ev) =>
    socket.on(ev, refresh),
  );
  socket.on(SocketEvent.VOTE_FINAL, onFinal);
}

async function refresh(): Promise<void> {
  const [token, table, user] = await Promise.all([authStore.getToken(), authStore.getTable(), authStore.getUser()]);
  // Not in the show yet (or signed out): nothing to watch, and no 401s to hammer.
  if (!token || !table) {
    if (state.venueId) {
      seenInvites = seenTurns = seenBallot = null;
      emit(EMPTY);
      runTicks();
    }
    return;
  }
  const { venueId, tableId } = table;
  const userId = user?.id ?? null;
  if (venueId !== state.venueId || userId !== state.userId) {
    seenInvites = seenTurns = seenBallot = null;
    state = { ...EMPTY };
  }
  emit({ venueId, tableId, userId });
  listen(token, venueId);
  // Only the newest answers count.
  const request = ++latest;
  const fresh = <T,>(apply: (value: T) => void) => (value: T) => {
    if (request === latest) apply(value);
  };
  await Promise.all([
    api.getOpenPerformance(venueId).then(fresh(applyOpen)),
    api.getInvites(venueId).then(fresh(applyInvites)),
    api.getQueue(venueId).then(fresh(applyQueue)),
  ]).catch(() => {});
}

export const ballotStore = {
  /** App starts the watch once and says where "your turn" leads. */
  start(navigate: { myTurn: (entry: QueueEntry) => void }) {
    go = navigate;
    if (pollTimer) return;
    refresh().catch(() => {});
    pollTimer = setInterval(() => refresh().catch(() => {}), POLL_MS);
  },
  /** Screens call this on arrival so they don't wait for the next poll. */
  focus(_venueId: string, _tableId: string) {
    refresh().catch(() => {});
  },
  dismissBallot() {
    emit({ dismissedId: state.open?.entry?.id ?? null });
  },
  refresh,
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

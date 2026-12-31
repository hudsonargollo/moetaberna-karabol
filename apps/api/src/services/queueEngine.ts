import { MAX_SONGS_IN_A_ROW, planRotation } from '@karaokebo/shared';
import { prisma } from '../config/db.js';

/**
 * The running order of a venue: what the lists show and what the stage plays.
 *
 * Postgres is the only copy. `position` holds the planned order (0..n-1 over the
 * PENDING rows) and the next song is always the first of them, so a screen can
 * never announce one thing and the stage play another.
 */

/** Songs sung longer ago than this belong to another night. */
const SAME_NIGHT_MS = 12 * 60 * 60 * 1000;

const chains = new Map<string, Promise<unknown>>();

/** One at a time per key: two phones asking at once must not interleave. */
export function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
  const run = (chains.get(key) ?? Promise.resolve()).then(work, work);
  chains.set(key, run.catch(() => {}));
  return run;
}

/** Re-orders the waiting songs by the two-in-a-row rule and returns them in that order. */
export function replanQueue(venueId: string) {
  return inTurn(venueId, async () => {
    const [waiting, sung] = await Promise.all([
      prisma.queueEntry.findMany({
        where: { venueId, status: 'PENDING' },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, position: true, tableId: true },
      }),
      prisma.queueEntry.findMany({
        where: {
          venueId,
          status: { in: ['PLAYING', 'COMPLETED'] },
          startedAt: { gt: new Date(Date.now() - SAME_NIGHT_MS) },
        },
        orderBy: { startedAt: 'desc' },
        take: MAX_SONGS_IN_A_ROW,
        select: { tableId: true },
      }),
    ]);

    const planned = planRotation(waiting, sung.map((song) => song.tableId));
    const writes = planned.flatMap((entry, index) =>
      entry.position === index ? [] : [prisma.queueEntry.update({ where: { id: entry.id }, data: { position: index } })],
    );
    if (writes.length) await prisma.$transaction(writes);
    return planned.map((entry, index) => ({ ...entry, position: index }));
  });
}

/** Where a new request goes before planning: behind everything waiting, or ahead of it. */
export async function newPosition(venueId: string, opts: { head?: boolean } = {}): Promise<number> {
  const edge = await prisma.queueEntry.aggregate({
    where: { venueId, status: 'PENDING' },
    _min: { position: true },
    _max: { position: true },
  });
  return opts.head ? (edge._min.position ?? 0) - 1 : (edge._max.position ?? -1) + 1;
}

import { redis } from '../config/redis.js';
import { resolveConsecutiveLimit } from '@karaokebo/shared';

/**
 * 3.3 Dynamic Density-Based Queue Algorithm.
 *
 * State lives in Redis (per PRD 4: Redis is the Pub/Sub + fast-mutation
 * backbone; Postgres holds the durable QueueEntry rows). Per venue:
 *   - `pending:{tableId}`   list  — queueEntryIds waiting for that table, in request order
 *   - `tablesWithPending`   set   — tableIds that currently have >=1 pending entry
 *   - `rotation`            list  — round-robin order of tables waiting for their next turn
 *   - `active`              hash  — { tableId, sungInBlock } for the table currently singing
 */
export class QueueEngine {
  constructor(private readonly venueId: string) {}

  private get k() {
    return {
      pending: (tableId: string) => `venue:${this.venueId}:pending:${tableId}`,
      tablesWithPending: `venue:${this.venueId}:tablesWithPending`,
      rotation: `venue:${this.venueId}:rotation`,
      active: `venue:${this.venueId}:active`,
    };
  }

  /**
   * Called when a patron adds a song to a table's queue. `head` puts it at the
   * front of that table's block — what staff use when they slot a request in
   * ahead of the waiting list instead of at the end.
   */
  async enqueue(tableId: string, queueEntryId: string, opts: { head?: boolean } = {}): Promise<void> {
    if (opts.head) {
      await redis.lpush(this.k.pending(tableId), queueEntryId);
    } else {
      await redis.rpush(this.k.pending(tableId), queueEntryId);
    }
    const added = await redis.sadd(this.k.tablesWithPending, tableId);

    const active = await redis.hgetall(this.k.active);
    const rotationHasTable = active.tableId === tableId || (await this.isInRotation(tableId));

    // New table joining the density pool — queue it for its turn unless it's already active.
    if (added === 1 && active.tableId !== tableId && !rotationHasTable) {
      if (opts.head) await redis.lpush(this.k.rotation, tableId);
      else await redis.rpush(this.k.rotation, tableId);
    }
  }

  /** Non-blocking KEYS for this venue's per-table pending lists. */
  private async pendingKeys(): Promise<string[]> {
    const pattern = `venue:${this.venueId}:pending:*`;
    const found: string[] = [];
    let cursor = '0';
    do {
      const [next, batch] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 200);
      cursor = next;
      found.push(...batch);
    } while (cursor !== '0');
    return found;
  }

  /**
   * Re-seeds the whole rotation from an explicit song order. The HTTP queue
   * routes own `position` in Postgres (that is what the board and the app
   * display), but the stage plays from these Redis lists — so any staff edit
   * that changes order or table assignment has to rewrite the lists here or
   * the drag in the panel would be cosmetic.
   *
   * `entries` is the pending set in final order; tables keep the order of their
   * first song in the rotation, which is what "move Mesa 3 up the list" means
   * to a host. The table currently singing stays out of the rotation (that is
   * `rotateAway`'s job when its block ends) so it can't get two turns in a row.
   */
  async rebuild(entries: { id: string; tableId: string }[], playingTableId: string | null): Promise<void> {
    const stale = await this.pendingKeys();
    if (stale.length) await redis.del(...stale);
    await redis.del(this.k.tablesWithPending, this.k.rotation);

    const seen = new Set<string>();
    const rotation: string[] = [];
    for (const entry of entries) {
      await redis.rpush(this.k.pending(entry.tableId), entry.id);
      if (!seen.has(entry.tableId)) {
        seen.add(entry.tableId);
        if (entry.tableId !== playingTableId) rotation.push(entry.tableId);
      }
    }

    if (seen.size) await redis.sadd(this.k.tablesWithPending, ...seen);
    if (rotation.length) await redis.rpush(this.k.rotation, ...rotation);

    const active = await redis.hgetall(this.k.active);
    if (!playingTableId) {
      await redis.del(this.k.active);
    } else if (active.tableId !== playingTableId) {
      // The song on stage changed under us (staff swapped the running entry) —
      // its table owns the slot again, starting a fresh block.
      await redis.hset(this.k.active, { tableId: playingTableId, sungInBlock: 0 });
    }
  }

  private async isInRotation(tableId: string): Promise<boolean> {
    const rotation = await redis.lrange(this.k.rotation, 0, -1);
    return rotation.includes(tableId);
  }

  private async activeTableCount(): Promise<number> {
    return redis.scard(this.k.tablesWithPending);
  }

  private async currentLimit(): Promise<number> {
    return resolveConsecutiveLimit(await this.activeTableCount());
  }

  /** Activates the next table in rotation if no table is currently singing. */
  private async ensureActive(): Promise<{ tableId: string; sungInBlock: number } | null> {
    const active = await redis.hgetall(this.k.active);
    if (active.tableId) {
      return { tableId: active.tableId, sungInBlock: Number(active.sungInBlock ?? 0) };
    }
    const nextTableId = await redis.lpop(this.k.rotation);
    if (!nextTableId) return null;
    await redis.hset(this.k.active, { tableId: nextTableId, sungInBlock: 0 });
    return { tableId: nextTableId, sungInBlock: 0 };
  }

  /** Rotates away from the currently active table, re-queuing it if it still has pending songs. */
  private async rotateAway(tableId: string): Promise<void> {
    await redis.del(this.k.active);
    const remaining = await redis.llen(this.k.pending(tableId));
    if (remaining > 0) {
      await redis.rpush(this.k.rotation, tableId); // remaining songs saved for their next turn
    } else {
      await redis.srem(this.k.tablesWithPending, tableId);
    }
  }

  /**
   * Pops the next queueEntryId to play, or null if the venue queue is empty.
   * Call `onSongCompleted` after playback finishes to advance the block counter.
   */
  async dequeueNext(): Promise<{ tableId: string; queueEntryId: string } | null> {
    for (let attempts = 0; attempts < 8; attempts++) {
      const active = await this.ensureActive();
      if (!active) return null;

      const limit = await this.currentLimit();
      if (active.sungInBlock >= limit) {
        await this.rotateAway(active.tableId);
        continue;
      }

      const queueEntryId = await redis.lpop(this.k.pending(active.tableId));
      if (!queueEntryId) {
        await this.rotateAway(active.tableId);
        continue;
      }

      return { tableId: active.tableId, queueEntryId };
    }
    return null;
  }

  /** Called when the currently playing song finishes (naturally or via venue skip). */
  async onSongCompleted(tableId: string): Promise<void> {
    const active = await redis.hgetall(this.k.active);
    if (active.tableId !== tableId) return;

    const sungInBlock = Number(active.sungInBlock ?? 0) + 1;
    const limit = await this.currentLimit();
    const stillHasPending = (await redis.llen(this.k.pending(tableId))) > 0;

    if (sungInBlock >= limit || !stillHasPending) {
      await this.rotateAway(tableId);
    } else {
      await redis.hset(this.k.active, { tableId, sungInBlock });
    }
  }
}

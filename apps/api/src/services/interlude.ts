import { pickInterludeTrack, INTERLUDE_TRACKS, VOTING_GRACE_SECONDS, type InterludeTrack } from '@karaokebo/shared';
import { redis, RedisKeys } from '../config/redis.js';
import { searchKaraoke } from './youtubeClient.js';

/**
 * The between-songs track the TV plays while the room votes.
 *
 * A curated title is resolved through the same search path patrons use, so
 * nothing here depends on a video ID going stale: playability is verified by the
 * search itself, and a track YouTube cannot serve is simply skipped for the next
 * one. Redis remembers the last few picks so a whole ballot window does not ride
 * on the same riff.
 */

const RECENT_KEEP = 5;
const QUALIFIER = 'official video';

export interface InterludeChoice {
  youtubeVideoId: string;
  title: string;
  channelTitle: string;
  label: string;
}

async function recentQueries(): Promise<string[]> {
  try {
    return (await redis.lrange(RedisKeys.interludeRecent, 0, RECENT_KEEP - 1)) ?? [];
  } catch {
    return [];
  }
}

async function rememberQuery(query: string): Promise<void> {
  try {
    await redis.lpush(RedisKeys.interludeRecent, query);
    await redis.ltrim(RedisKeys.interludeRecent, 0, RECENT_KEEP - 1);
  } catch {
    /* a lost memory only makes the next pick less varied */
  }
}

/**
 * @param attempts how many distinct tracks to try before giving up. Each miss
 * costs one search; the search cache means a night-long run rarely pays it twice.
 */
export async function resolveInterlude(attempts = 3): Promise<InterludeChoice | null> {
  const recent = await recentQueries();
  const order: InterludeTrack[] = [pickInterludeTrack(recent)];
  while (order.length < Math.min(attempts, INTERLUDE_TRACKS.length)) {
    const next = pickInterludeTrack([...recent, ...order.map((t) => t.query)]);
    if (order.some((t) => t.query === next.query)) break;
    order.push(next);
  }

  for (const track of order) {
    const results = await searchKaraoke(track.query, QUALIFIER);
    const winner = results[0];
    if (!winner?.youtubeVideoId) continue;
    await rememberQuery(track.query);
    return {
      youtubeVideoId: winner.youtubeVideoId,
      title: winner.title,
      channelTitle: winner.channelTitle,
      label: track.label,
    };
  }

  return null;
}

/**
 * The track the TV should be playing right now. Sticky for one ballot window:
 * the board re-reads this on every poll, and a fresh pick each time would reload
 * the player and cut the music short a few seconds in.
 */
export async function currentInterlude(): Promise<InterludeChoice | null> {
  try {
    const cached = await redis.get(RedisKeys.interludeCurrent);
    if (cached) {
      const parsed = JSON.parse(cached) as InterludeChoice;
      if (parsed?.youtubeVideoId) return parsed;
    }
  } catch {
    /* fall through and resolve one */
  }

  const choice = await resolveInterlude();
  if (!choice) return null;
  try {
    await redis.set(RedisKeys.interludeCurrent, JSON.stringify(choice), 'EX', VOTING_GRACE_SECONDS);
  } catch {
    /* without redis the board just re-resolves, which costs quota but still plays */
  }
  return choice;
}

import { env } from '../config/env.js';
import { redis, RedisKeys } from '../config/redis.js';
import { cleanSongTitle, isBannedMusic } from '@karaokebo/shared';

const allowed = (song: { title: string; channelTitle: string }) => !isBannedMusic(song.title, song.channelTitle);

/**
 * 3.1 YouTube Integration & Quota Protection Engine
 *
 * Jobs:
 *   1. Search restricted to embeddable music videos so a patron can only
 *      queue what the TV board can actually play;
 *   2. Per-video playability checks (embeddable, public, region-allowed),
 *      run at search time and enqueue time;
 *   3. Multi-tier Quota Mitigation:
 *      - Redis query caching (6h)
 *      - Local Curated + Self-Growing Karaoke Catalog (instant zero-quota matches)
 *      - Automatic Quota Degradation: On 403 quotaExceeded or missing API key,
 *        gracefully serves matching local/cached catalog without throwing 502/503.
 *      - Zero-quota playability bypass for known catalog videos.
 */
const API = 'https://www.googleapis.com/youtube/v3';
const SEARCH_CACHE_SECONDS = 60 * 60 * 6;
const PLAYABLE_CACHE_SECONDS = 60 * 60 * 24;
const QUOTA_EXHAUSTED_TTL_SECONDS = 60 * 60 * 6; // 6 hours backoff when quota is hit

export interface YoutubeSearchResult {
  youtubeVideoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string | null;
}

export type PlayabilityReason = 'not_found' | 'not_embeddable' | 'not_public' | 'unavailable' | 'region_blocked';
export type Playability = { playable: true } | { playable: false; reason: PlayabilityReason };

/** Thrown when the API key is missing or YouTube itself fails — callers decide whether to fail open. */
export class YoutubeUnavailableError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
  }
}

interface SearchItem {
  id: { videoId?: string };
  snippet: { title: string; channelTitle: string; thumbnails: { medium?: { url: string }; default?: { url: string } } };
}

interface VideoItem {
  id: string;
  status: { embeddable: boolean; privacyStatus: string; uploadStatus: string };
  contentDetails: { regionRestriction?: { allowed?: string[]; blocked?: string[] } };
}

export const SEED_CATALOG: YoutubeSearchResult[] = [];

/** Check if YouTube API quota is currently marked exhausted in Redis */
export async function isQuotaExhausted(): Promise<boolean> {
  try {
    const val = await redis.get(RedisKeys.ytQuotaExhausted);
    return val === '1';
  } catch {
    return false;
  }
}

/** Mark quota as exhausted for a given TTL */
export async function markQuotaExhausted(ttlSeconds = QUOTA_EXHAUSTED_TTL_SECONDS): Promise<void> {
  try {
    await redis.set(RedisKeys.ytQuotaExhausted, '1', 'EX', ttlSeconds);
    console.warn(`[youtube] YouTube API Quota marked exhausted for ${ttlSeconds}s. Degraded to local catalog.`);
  } catch (err) {
    console.error('[youtube] could not mark quota exhausted in redis', err);
  }
}

/** Clear quota exhaustion status (useful for admin / resets) */
export async function clearQuotaExhausted(): Promise<void> {
  try {
    await redis.del(RedisKeys.ytQuotaExhausted);
  } catch (err) {
    console.error('[youtube] could not clear quota in redis', err);
  }
}

/** Save verified song results to the local catalog in Redis */
export async function saveToCatalog(songs: YoutubeSearchResult[]): Promise<void> {
  if (!songs || songs.length === 0) return;
  try {
    const pipeline = redis.pipeline();
    for (const song of songs) {
      pipeline.set(RedisKeys.ytCatalogSong(song.youtubeVideoId), JSON.stringify(song));
      pipeline.sadd(RedisKeys.ytCatalogList, song.youtubeVideoId);
      // Pre-mark as playable in cache
      pipeline.set(RedisKeys.ytPlayable(song.youtubeVideoId), JSON.stringify({ playable: true }), 'EX', PLAYABLE_CACHE_SECONDS);
    }
    await pipeline.exec();
  } catch (err) {
    console.error('[youtube] failed to save songs to local catalog', err);
  }
}

/** Search the local/cached song catalog using keyword & fuzzy ranking */
export async function searchLocalCatalog(query: string): Promise<YoutubeSearchResult[]> {
  const normQuery = query.trim().toLowerCase();
  const queryTokens = normQuery.split(/\s+/).filter(Boolean);

  // 1. Gather all candidates from SEED_CATALOG + dynamic Redis catalog
  const candidatesMap = new Map<string, YoutubeSearchResult>();
  for (const s of SEED_CATALOG) {
    candidatesMap.set(s.youtubeVideoId, s);
  }

  try {
    const dynamicIds = await redis.smembers(RedisKeys.ytCatalogList);
    if (dynamicIds.length > 0) {
      const keys = dynamicIds.slice(0, 100).map((id) => RedisKeys.ytCatalogSong(id));
      const jsonItems = await redis.mget(keys);
      for (const raw of jsonItems) {
        if (!raw) continue;
        const parsed = JSON.parse(raw) as YoutubeSearchResult;
        if (parsed?.youtubeVideoId) {
          candidatesMap.set(parsed.youtubeVideoId, parsed);
        }
      }
    }
  } catch (err) {
    console.warn('[youtube] error reading dynamic catalog from redis, using seed only', err);
  }

  const allCandidates = Array.from(candidatesMap.values()).filter(allowed);

  // If query is empty or "*", return top songs from catalog
  if (!normQuery || normQuery === '*') {
    return allCandidates.slice(0, 15);
  }

  // 2. Score and rank candidates
  interface ScoredCandidate {
    song: YoutubeSearchResult;
    score: number;
  }

  const scored: ScoredCandidate[] = [];

  for (const song of allCandidates) {
    const normTitle = song.title.toLowerCase();
    const normChannel = song.channelTitle.toLowerCase();
    const haystack = `${normTitle} ${normChannel}`;

    let score = 0;

    // Exact title match
    if (normTitle.includes(normQuery)) {
      score += 100;
      if (normTitle.startsWith(normQuery)) score += 50;
    }

    // Token matches
    let allTokensMatch = true;
    for (const token of queryTokens) {
      if (haystack.includes(token)) {
        score += 20;
      } else {
        allTokensMatch = false;
      }
    }

    if (allTokensMatch && queryTokens.length > 1) {
      score += 40;
    }

    if (score > 0) {
      scored.push({ song, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 15).map((s) => s.song);
}

async function ytGet<T>(resource: string, params: Record<string, string>): Promise<T> {
  if (!env.youtubeApiKey) throw new YoutubeUnavailableError('YouTube API key is not configured');
  const url = new URL(`${API}/${resource}`);
  for (const [k, v] of Object.entries({ ...params, key: env.youtubeApiKey })) url.searchParams.set(k, v);

  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.text();
    console.error(`[youtube] ${resource} failed`, res.status, body.slice(0, 300));

    // Detect Google YouTube Data API quota exhaustion
    if (res.status === 403 && (body.includes('quotaExceeded') || body.includes('dailyLimitExceeded'))) {
      await markQuotaExhausted();
    }

    throw new YoutubeUnavailableError(`YouTube ${resource} failed with ${res.status}`, res.status);
  }
  return (await res.json()) as T;
}

function judge(item: VideoItem, region: string): Playability {
  const { status, contentDetails } = item;
  if (status.uploadStatus !== 'processed') return { playable: false, reason: 'unavailable' };
  if (status.privacyStatus !== 'public' && status.privacyStatus !== 'unlisted') return { playable: false, reason: 'not_public' };
  if (!status.embeddable) return { playable: false, reason: 'not_embeddable' };
  const rr = contentDetails.regionRestriction;
  if (rr?.allowed && !rr.allowed.includes(region)) return { playable: false, reason: 'region_blocked' };
  if (rr?.blocked?.includes(region)) return { playable: false, reason: 'region_blocked' };
  return { playable: true };
}

/** Verdict per video id. Cached; checks local catalog first, falls back to API when available. */
export async function checkPlayability(videoIds: string[]): Promise<Record<string, Playability>> {
  const ids = [...new Set(videoIds)];
  const verdicts: Record<string, Playability> = {};
  const missing: string[] = [];

  // 1. Check Redis playability cache
  for (const id of ids) {
    const cached = await redis.get(RedisKeys.ytPlayable(id));
    if (cached) {
      verdicts[id] = JSON.parse(cached) as Playability;
    } else {
      // Check if it's in our seed catalog
      const inSeed = SEED_CATALOG.find((s) => s.youtubeVideoId === id);
      if (inSeed) {
        verdicts[id] = { playable: true };
        await redis.set(RedisKeys.ytPlayable(id), JSON.stringify(verdicts[id]), 'EX', PLAYABLE_CACHE_SECONDS);
      } else {
        missing.push(id);
      }
    }
  }

  if (missing.length === 0) return verdicts;

  // 2. If quota is exhausted or API key is not set, fail open for missing videos
  const quotaExhausted = await isQuotaExhausted();
  if (quotaExhausted || !env.youtubeApiKey) {
    for (const id of missing) {
      verdicts[id] = { playable: true };
      await redis.set(RedisKeys.ytPlayable(id), JSON.stringify(verdicts[id]), 'EX', 60 * 60);
    }
    return verdicts;
  }

  // 3. Query YouTube API videos.list for remaining IDs
  for (let i = 0; i < missing.length; i += 50) {
    const batch = missing.slice(i, i + 50);
    try {
      const data = await ytGet<{ items: VideoItem[] }>('videos', {
        part: 'status,contentDetails',
        id: batch.join(','),
      });
      const seen = new Map(data.items.map((item) => [item.id, item]));
      for (const id of batch) {
        const item = seen.get(id);
        verdicts[id] = item ? judge(item, env.youtubeRegionCode) : { playable: false, reason: 'not_found' };
        await redis.set(RedisKeys.ytPlayable(id), JSON.stringify(verdicts[id]), 'EX', PLAYABLE_CACHE_SECONDS);
      }
    } catch (err) {
      console.warn('[youtube] checkPlayability API call failed, failing open for batch', batch, err);
      for (const id of batch) {
        verdicts[id] = { playable: true };
      }
    }
  }

  return verdicts;
}

/**
 * Sanitized karaoke search: query cache -> live YouTube API -> fallback to local catalog on quota/outage
 *
 * `qualifier` is what gets appended to the query. Patrons search for 'karaoke';
 * the between-songs interlude searches for the studio track instead, and keeps
 * its own cache namespace so the two never answer for each other. Non-karaoke
 * results stay out of the local catalog, which is the library a patron is
 * offered when the quota runs out — official videos do not belong in it.
 */
export async function searchKaraoke(query: string, qualifier = 'karaoke'): Promise<YoutubeSearchResult[]> {
  if (isBannedMusic(query)) return [];
  // Filtered on the way out, so results cached or catalogued earlier are covered too.
  return (await searchAny(query, qualifier)).filter(allowed);
}

async function searchAny(query: string, qualifier: string): Promise<YoutubeSearchResult[]> {
  const normalized = query.trim().toLowerCase().replace(/\s+/g, ' ');
  const cacheKey = RedisKeys.ytSearch(qualifier === 'karaoke' ? normalized : `${normalized}::${qualifier}`);
  const persistentCatalog = qualifier === 'karaoke';

  // 1. Check search cache
  const cached = await redis.get(cacheKey);
  if (cached) {
    try {
      const results = JSON.parse(cached) as YoutubeSearchResult[];
      if (Array.isArray(results) && results.length > 0) return results;
    } catch {
      // ignore JSON parse error
    }
  }

  // 2. Check quota exhaustion flag
  const quotaExhausted = await isQuotaExhausted();
  if (quotaExhausted || !env.youtubeApiKey) {
    // The catalog only holds karaoke, so it cannot stand in for a different kind
    // of track. Say "nothing found" and let the caller choose another song.
    if (!persistentCatalog) return [];
    console.info('[youtube] using local catalog search for:', normalized);
    const localResults = await searchLocalCatalog(normalized);
    if (localResults.length > 0) {
      await redis.set(cacheKey, JSON.stringify(localResults), 'EX', SEARCH_CACHE_SECONDS);
      return localResults;
    }
    const topCatalog = await searchLocalCatalog('*');
    return topCatalog.slice(0, 5);
  }

  // 3. Attempt YouTube Data API v3 search
  try {
    const data = await ytGet<{ items: SearchItem[] }>('search', {
      part: 'snippet',
      type: 'video',
      videoCategoryId: '10', // Music
      videoEmbeddable: 'true',
      videoSyndicated: 'true', // playable outside youtube.com
      safeSearch: 'strict',
      regionCode: env.youtubeRegionCode,
      maxResults: '15',
      q: `${normalized} ${qualifier}`,
    });

    const candidates = data.items
      .filter((item) => item.id.videoId)
      .map((item) => ({
        youtubeVideoId: item.id.videoId!,
        title: item.snippet.title,
        channelTitle: item.snippet.channelTitle,
        thumbnailUrl: item.snippet.thumbnails.medium?.url ?? item.snippet.thumbnails.default?.url ?? null,
      }));

    // Re-verify playability
    const verdicts = await checkPlayability(candidates.map((c) => c.youtubeVideoId));
    const results = candidates.filter((c) => verdicts[c.youtubeVideoId]?.playable);

    if (results.length > 0) {
      // Save results to both query cache and persistent local catalog
      await redis.set(cacheKey, JSON.stringify(results), 'EX', SEARCH_CACHE_SECONDS);
      if (persistentCatalog) await saveToCatalog(results);
      return results;
    }

    // If YouTube returned no embeddable results, fall back to local catalog
    if (persistentCatalog) {
      const localFallback = await searchLocalCatalog(normalized);
      if (localFallback.length > 0) {
        await redis.set(cacheKey, JSON.stringify(localFallback), 'EX', SEARCH_CACHE_SECONDS);
        return localFallback;
      }
    }

    return results;
  } catch (err) {
    console.warn(`[youtube] live search failed for "${normalized}", falling back to local catalog:`, err);
    if (!persistentCatalog) return [];
    // Quota exhausted or network issue -> degrade gracefully to local catalog
    const localFallback = await searchLocalCatalog(normalized);
    if (localFallback.length > 0) {
      await redis.set(cacheKey, JSON.stringify(localFallback), 'EX', SEARCH_CACHE_SECONDS);
      return localFallback;
    }

    // If local catalog has no matches, return general top catalog songs rather than failing with 502/503
    const topCatalog = await searchLocalCatalog('*');
    return topCatalog.slice(0, 5);
  }
}

/**
 * Searches for an alternative working karaoke video ID for the given song title,
 * excluding known broken/restricted video IDs.
 */
export async function findAlternativeKaraoke(
  title: string,
  excludedIds: string[] = [],
): Promise<YoutubeSearchResult | null> {
  const normExcluded = new Set(excludedIds.filter(Boolean));
  const query = cleanSongTitle(title);
  if (!query) return null;

  // 1. Search local/cached catalog first
  const localResults = await searchLocalCatalog(query);
  for (const item of localResults) {
    if (!normExcluded.has(item.youtubeVideoId)) {
      const verdicts = await checkPlayability([item.youtubeVideoId]);
      if (verdicts[item.youtubeVideoId]?.playable) {
        return item;
      }
    }
  }

  // 2. Query live YouTube API if available
  const quotaExhausted = await isQuotaExhausted();
  if (!quotaExhausted && env.youtubeApiKey) {
    const searchVariants = [
      `${query} karaoke`,
      `${query} instrumental letra`,
      `${query} sing along`,
    ];

    for (const q of searchVariants) {
      try {
        const data = await ytGet<{ items: SearchItem[] }>('search', {
          part: 'snippet',
          type: 'video',
          videoCategoryId: '10',
          videoEmbeddable: 'true',
          videoSyndicated: 'true',
          safeSearch: 'strict',
          regionCode: env.youtubeRegionCode,
          maxResults: '10',
          q,
        });

        const candidates = data.items
          .filter((item) => item.id.videoId && !normExcluded.has(item.id.videoId))
          .filter((item) => !isBannedMusic(item.snippet.title, item.snippet.channelTitle))
          .map((item) => ({
            youtubeVideoId: item.id.videoId!,
            title: item.snippet.title,
            channelTitle: item.snippet.channelTitle,
            thumbnailUrl: item.snippet.thumbnails.medium?.url ?? item.snippet.thumbnails.default?.url ?? null,
          }));

        if (candidates.length > 0) {
          const verdicts = await checkPlayability(candidates.map((c) => c.youtubeVideoId));
          for (const cand of candidates) {
            if (verdicts[cand.youtubeVideoId]?.playable) {
              await saveToCatalog([cand]);
              return cand;
            }
          }
        }
      } catch (err) {
        console.warn(`[youtube] findAlternativeKaraoke search "${q}" failed:`, err);
      }
    }
  }

  return null;
}

export interface VideoRef {
  youtubeVideoId: string;
  title: string;
  artist: string | null;
}

interface SnippetItem {
  id: string;
  snippet: { title: string; channelTitle: string; resourceId?: { videoId?: string } };
}

/** "Queen - Topic" and "QueenVEVO" are the channel's plumbing, not the artist. */
export function channelArtist(channel: string | undefined): string | null {
  const name = (channel ?? '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim();
  return name || null;
}

const toRef = (id: string, item: SnippetItem): VideoRef => ({
  youtubeVideoId: id,
  title: item.snippet.title,
  artist: channelArtist(item.snippet.channelTitle),
});

/** Title and channel for one pasted video. Null when YouTube has no such video. */
export async function videoRef(videoId: string): Promise<VideoRef | null> {
  const data = await ytGet<{ items: SnippetItem[] }>('videos', { part: 'snippet', id: videoId });
  return data.items[0] ? toRef(videoId, data.items[0]) : null;
}

/**
 * The house rule for one video id. The title a client sends proves nothing, so
 * the catalog (or YouTube, one quota unit, remembered) is asked what it really
 * is. If neither can say, the texts at hand decide.
 */
export async function isBannedVideo(videoId: string, ...texts: (string | null | undefined)[]): Promise<boolean> {
  if (isBannedMusic(...texts)) return true;
  const verdictAt = `yt:banned:${videoId}`;
  const cached = await redis.get(verdictAt);
  if (cached) return cached === '1';
  let names: string[];
  const known = await redis.get(RedisKeys.ytCatalogSong(videoId));
  if (known) {
    const song = JSON.parse(known) as YoutubeSearchResult;
    names = [song.title, song.channelTitle];
  } else {
    try {
      const ref = await videoRef(videoId);
      if (!ref) return false;
      names = [ref.title, ref.artist ?? ''];
    } catch (err) {
      if (!(err instanceof YoutubeUnavailableError)) throw err;
      return false;
    }
  }
  const banned = isBannedMusic(...names);
  // Short enough that a word added to the list applies the same night.
  await redis.set(verdictAt, banned ? '1' : '0', 'EX', 60 * 60);
  return banned;
}

/** The playable videos of a public or unlisted YouTube playlist, in its order. */
export async function playlistVideos(listId: string, max = 200): Promise<VideoRef[]> {
  const ids: string[] = [];
  let pageToken = '';
  do {
    const page = await ytGet<{ items: SnippetItem[]; nextPageToken?: string }>('playlistItems', {
      part: 'snippet',
      playlistId: listId,
      maxResults: '50',
      ...(pageToken ? { pageToken } : {}),
    });
    for (const item of page.items) {
      const id = item.snippet.resourceId?.videoId;
      if (id && ids.length < max) ids.push(id);
    }
    pageToken = page.nextPageToken ?? '';
  } while (pageToken && ids.length < max);

  if (ids.length === 0) return [];
  const verdicts = await checkPlayability(ids);
  const playable = ids.filter((id) => verdicts[id]?.playable);
  const details = new Map<string, SnippetItem>();
  for (let i = 0; i < playable.length; i += 50) {
    const data = await ytGet<{ items: SnippetItem[] }>('videos', {
      part: 'snippet',
      id: playable.slice(i, i + 50).join(','),
    });
    for (const item of data.items) details.set(item.id, item);
  }
  return playable.flatMap((id) => {
    const item = details.get(id);
    return item ? [toRef(id, item)] : [];
  });
}

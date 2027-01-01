export type QueueEntryStatus = 'PENDING' | 'PLAYING' | 'COMPLETED' | 'SKIPPED';
export type PerformanceMode = 'SOLO' | 'DUO' | 'BATTLE';

export interface QueueEntry {
  id: string;
  venueId: string;
  tableId: string;
  tableLabel?: string;
  songId: string;
  youtubeVideoId: string;
  title: string;
  requestedBy: string;
  status: QueueEntryStatus;
  mode: PerformanceMode;
  position: number;
  createdAt: string;
}

/** With other tables waiting, no table takes the stage more than this many times running. */
export const MAX_SONGS_IN_A_ROW = 2;

/**
 * The order the waiting songs will be sung in.
 *
 * Tables take turns of up to two songs, in the order their first waiting song
 * appears in `waiting`; each table's own songs keep their order. `lastSung` is
 * the tables of the latest songs on stage, newest first: a table half way
 * through its turn finishes it, and one that just had two goes to the back.
 * A table that is alone in the list sings everything it asked for.
 *
 * Planning an already planned list returns it unchanged.
 */
export function planRotation<T extends { tableId: string }>(waiting: T[], lastSung: string[] = []): T[] {
  const byTable = new Map<string, T[]>();
  for (const song of waiting) {
    const own = byTable.get(song.tableId);
    if (own) own.push(song);
    else byTable.set(song.tableId, [song]);
  }

  const planned: T[] = [];
  const take = (tableId: string, count: number) => {
    planned.push(...byTable.get(tableId)!.splice(0, count));
  };

  const turns = [...byTable.keys()];
  const onStage = lastSung[0];
  if (onStage !== undefined && byTable.has(onStage)) {
    const other = lastSung.findIndex((tableId) => tableId !== onStage);
    const streak = other === -1 ? lastSung.length : other;
    turns.splice(turns.indexOf(onStage), 1);
    if (streak < MAX_SONGS_IN_A_ROW) take(onStage, MAX_SONGS_IN_A_ROW - streak);
    if (byTable.get(onStage)!.length) turns.push(onStage);
  }

  while (turns.length) {
    const tableId = turns.shift()!;
    if (!byTable.get(tableId)!.length) continue;
    take(tableId, MAX_SONGS_IN_A_ROW);
    if (byTable.get(tableId)!.length) turns.push(tableId);
  }
  return planned;
}

/**
 * Two letters to stand in for a singer who has no photo — the TV board and the
 * phone both show these, so a name reads the same on both screens.
 */
export function singerInitials(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/**
 * Cleans YouTube karaoke video titles to show artist and song cleanly
 * without noise words, tags, track numbers, or brackets.
 */
export function cleanSongTitle(rawTitle: string): string {
  if (!rawTitle) return '';
  const title = rawTitle
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[•|~]/g, ' - ')
    .replace(/^\s*(?:\d+[\.\-\)]\s*|\#\d+\s+)/, '')
    .replace(/\s*\([^)]*(?:karaoke|instrumental|lyrics?|letra|version|official|pista|audio|video|hd|4k|1080p|acustico|acoustic|cover|remaster|extended|edit|cc|sing along|con letra)[^)]*\)/gi, '')
    .replace(/\s*\[[^\]]*(?:karaoke|instrumental|lyrics?|letra|version|official|pista|audio|video|hd|4k|1080p|acustico|acoustic|cover|remaster|extended|edit|cc|sing along|con letra)[^\]]*\]/gi, '')
    .replace(/(?:\s*-\s*|\s+)(?:karaoke|instrumental|lyrics?|letra|official audio|official video|con letra|pista de karaoke|obskure|sing king|karafun|sunfly|zoom karaoke|karaokemedia)\b.*$/gi, '')
    .replace(/\s+-\s*$/, '')
    .replace(/^\s*-\s+/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return title || rawTitle.trim();
}

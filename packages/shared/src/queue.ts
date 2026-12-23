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

export interface TableBlock {
  tableId: string;
  entryIds: string[];
  maxConsecutive: number;
  sungInBlock: number;
}

/** 3.3 Dynamic Density-Based Queue Algorithm */
export function resolveConsecutiveLimit(activeTableCount: number): number {
  return activeTableCount > 1 ? 2 : 3;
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

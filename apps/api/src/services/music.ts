import type { Playlist, PlaylistTrack } from '@prisma/client';
import { isBannedMusic } from '@karaokebo/shared';
import { prisma } from '../config/db.js';
import { barNight } from '../utils/venueClock.js';

/**
 * The lineup is the music the TV plays between singers. It loops, remembers
 * where it stopped, and on a new night takes the playlist scheduled for that
 * weekday (if any) before the first track plays.
 */

export type Lineup = Playlist & { tracks: PlaylistTrack[] };

const withTracks = { tracks: { orderBy: [{ position: 'asc' as const }, { createdAt: 'asc' as const }] } };

/** Banned genres stay stored but are never listed, copied or played. */
const houseRules = (list: Lineup): Lineup => ({
  ...list,
  tracks: list.tracks.filter((t) => !isBannedMusic(t.title, t.artist)),
});

export async function findList(id: string): Promise<Lineup | null> {
  const list = await prisma.playlist.findUnique({ where: { id }, include: withTracks });
  return list && houseRules(list);
}

export async function lineupForTonight(venueId: string): Promise<Lineup> {
  const lineup = await prisma.playlist.upsert({
    where: { lineupOf: venueId },
    update: {},
    create: { venueId, lineupOf: venueId, name: 'Cola' },
    include: withTracks,
  });

  const night = barNight();
  if (lineup.loadedNight === night.key) return houseRules(lineup);

  const scheduled = await prisma.playlistDay.findUnique({
    where: { venueId_day: { venueId, day: night.day } },
    include: { playlist: { include: withTracks } },
  });

  await prisma.$transaction(async (tx) => {
    // Claim the night first: two screens asking at once must not load it twice.
    const claim = await tx.playlist.updateMany({
      where: { id: lineup.id, OR: [{ loadedNight: null }, { loadedNight: { not: night.key } }] },
      data: { loadedNight: night.key },
    });
    if (claim.count === 0 || !scheduled || scheduled.playlist.tracks.length === 0) return;
    await copyTracks(tx, scheduled.playlist.tracks, lineup.id);
  });
  return (await findList(lineup.id))!;
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** Replaces the lineup with another list's tracks and rewinds to its first. */
export async function copyTracks(tx: Tx, tracks: PlaylistTrack[], lineupId: string): Promise<void> {
  await tx.playlistTrack.deleteMany({ where: { playlistId: lineupId } });
  await tx.playlistTrack.createMany({
    data: tracks.map((t, position) => ({
      playlistId: lineupId,
      youtubeVideoId: t.youtubeVideoId,
      title: t.title,
      artist: t.artist,
      position,
    })),
  });
  await tx.playlist.update({ where: { id: lineupId }, data: { currentTrackId: null, positionSec: 0 } });
}

/** The track a break should play: the remembered one, else the first. */
export function currentTrack(lineup: Lineup): PlaylistTrack | null {
  return lineup.tracks.find((t) => t.id === lineup.currentTrackId) ?? lineup.tracks[0] ?? null;
}

/** The one after `trackId`, wrapping to the top. */
export function trackAfter(lineup: Lineup, trackId: string): PlaylistTrack | null {
  if (lineup.tracks.length === 0) return null;
  const at = lineup.tracks.findIndex((t) => t.id === trackId);
  return lineup.tracks[(at + 1) % lineup.tracks.length];
}

export function setCurrent(lineupId: string, trackId: string | null) {
  return prisma.playlist.update({ where: { id: lineupId }, data: { currentTrackId: trackId, positionSec: 0 } });
}

/** What the TV needs to play a lineup track. */
export function boardTrack(lineup: Lineup, track: PlaylistTrack) {
  return {
    trackId: track.id,
    youtubeVideoId: track.youtubeVideoId,
    title: track.title,
    label: track.artist ? `${track.artist} — ${track.title}` : track.title,
    startAt: track.id === lineup.currentTrackId ? lineup.positionSec : 0,
  };
}

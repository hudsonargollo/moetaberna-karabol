/**
 * The interlude — what the TV plays while the room votes.
 *
 * These are titles, never video IDs: the api resolves them through the same
 * YouTube search + playability re-check the karaoke search already runs, so a
 * taken-down video degrades to another result instead of leaving the screen
 * silent. Search is the authority on what plays.
 *
 * Only well-known rock is listed, in the venue's own language: the ballot needs
 * the crowd to stay in the room, and a track nobody recognizes sends them to
 * their phones before they vote.
 */

export interface InterludeTrack {
  /** Query sent to YouTube. Artist first so the right video ranks top. */
  query: string;
  /** Shown on the TV while it plays. */
  label: string;
}

export const INTERLUDE_TRACKS: InterludeTrack[] = [
  { query: 'AC/DC Highway to Hell', label: 'AC/DC — Highway to Hell' },
  { query: 'Queen We Will Rock You', label: 'Queen — We Will Rock You' },
  { query: 'Bon Jovi Livin on a Prayer', label: "Bon Jovi — Livin' on a Prayer" },
  { query: 'Nirvana Smells Like Teen Spirit', label: 'Nirvana — Smells Like Teen Spirit' },
  { query: 'Guns N Roses Welcome to the Jungle', label: "Guns N' Roses — Welcome to the Jungle" },
  { query: 'Survivor Eye of the Tiger', label: 'Survivor — Eye of the Tiger' },
  { query: 'The White Stripes Seven Nation Army', label: 'The White Stripes — Seven Nation Army' },
  { query: 'Coldplay Viva La Vida', label: 'Coldplay — Viva la Vida' },
  { query: 'Imagine Dragons Radioactive', label: 'Imagine Dragons — Radioactive' },
  { query: 'Journey Do Not Stop Believin', label: "Journey — Don't Stop Believin'" },
  { query: 'Los Prisioneros El Baile de los Que Sobran', label: 'Los Prisioneros — El Baile de los que Sobran' },
  { query: 'Soda Stereo De Musica Ligera', label: 'Soda Stereo — De Música Ligera' },
  { query: 'Enanitos Verdes Lamento Boliviano', label: 'Enanitos Verdes — Lamento Boliviano' },
  { query: 'ManA Rayo de Sol', label: 'Maná — Rayo de Sol' },
  { query: 'Juanes La Camisa Negra', label: 'Juanes — La Camisa Negra' },
  { query: 'Santana Smooth feat Rob Thomas', label: 'Santana — Smooth' },
  { query: 'Red Hot Chili Peppers Californication', label: 'Red Hot Chili Peppers — Californication' },
  { query: 'The Cranberries Zombie', label: 'The Cranberries — Zombie' },
];

/**
 * Pick the next interlude track, avoiding the ones just played so the room does
 * not hear the same riff twice in a row while it is still deciding the vote.
 */
export function pickInterludeTrack(recentQueries: string[] = []): InterludeTrack {
  const fresh = INTERLUDE_TRACKS.filter((t) => !recentQueries.includes(t.query));
  const pool = fresh.length > 0 ? fresh : INTERLUDE_TRACKS;
  return pool[Math.floor(Math.random() * pool.length)];
}

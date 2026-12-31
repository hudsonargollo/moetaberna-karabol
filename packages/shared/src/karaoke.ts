/**
 * Only karaoke cuts go on the list: asking YouTube for "<song> karaoke" still
 * returns original videos, live shows and lyric videos with the singer on them.
 * A video says what it is in its title or its channel.
 */
const KARAOKE_MARKS =
  /karaok|karaoque|karafun|sing king|popularoke|videoke|backing track|instrumental|minus one|sing[ -]?along|sing with me|\bpista\b|カラオケ|노래방|караоке/i;

export function isKaraokeVersion(...texts: (string | null | undefined)[]): boolean {
  return KARAOKE_MARKS.test(texts.filter(Boolean).join(' '));
}

export const NOT_KARAOKE_MESSAGE = 'Solo entran versiones karaoke. Busca la canción y elige una que diga "Karaoke".';

/**
 * House rule: Moe plays no reggaeton and no cumbia — rock, Latin rock, metal
 * and their neighbours only.
 *
 * YouTube does not label genres, so this matches words in a song's title, its
 * channel or a search: the genre's own names and the best-known artists. It is
 * a blocklist, not genre detection — add to it when something slips through.
 */

const BANNED_TERMS = [
  // the genres and their offshoots
  'reggaeton', 'regueton', 'reguetton', 'reggeton', 'regeton', 'cumbia', 'cumbias', 'cumbiero', 'cumbiera',
  'perreo', 'dembow', 'trap latino', 'urbano latino',
  // reggaeton artists
  'bad bunny', 'daddy yankee', 'j balvin', 'maluma', 'karol g', 'ozuna', 'anuel', 'feid', 'don omar',
  'wisin', 'yandel', 'nicky jam', 'rauw alejandro', 'myke towers', 'farruko', 'zion y lennox',
  'zion & lennox', 'becky g', 'sech', 'jhay cortez', 'jhayco', 'eladio carrion', 'ryan castro', 'blessd',
  'lunay', 'tego calderon', 'ivy queen', 'arcangel', 'chencho', 'de la ghetto', 'quevedo', 'young miko',
  // cumbia bands
  'los angeles azules', 'damas gratis', 'grupo nectar', 'agua marina', 'grupo 5', 'rafaga', 'los palmeras',
  'la nueva luna', 'yerba brava', 'amar azul', 'grupo canaveral', 'aniceto molina', 'celso pina',
  'armonia 10', 'corazon serrano', 'sonora dinamita', 'pibes chorros', 'los mirlos', 'gilda', 'rombai',
  'marama', 'la delio valdez', 'ke personajes', 'la konga', "la k'onga",
];

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const BANNED = new RegExp(`(^|[^a-z0-9])(${BANNED_TERMS.join('|')})([^a-z0-9]|$)`);

/** True when any of the texts names a banned genre or one of its artists. */
export function isBannedMusic(...texts: (string | null | undefined)[]): boolean {
  return texts.some((t) => !!t && BANNED.test(plain(t)));
}

export const BANNED_MUSIC_MESSAGE = 'En Moe no suena reggaetón ni cumbia. Elige rock, rock latino o metal.';

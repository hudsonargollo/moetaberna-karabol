// MOE TABERNA OPEN MIC character + scene art. RN's bundler needs static
// `require()` calls (no dynamic paths), so every asset is listed here once and
// imported by name. The crew is "Moe's Motte": three real Santa Cruz (Bolivia)
// rock 'n' roll characters, in the bar's real gold/magenta-on-black palette.
export const karabol = {
  // Brand marks (recreated from the bar's original Instagram logo).
  logo: require('../../assets/karabol/logo.webp'),
  wordmark: require('../../assets/karabol/wordmark.webp'),
  // The Moe's Motte crew.
  crewLineup: require('../../assets/karabol/crew-lineup.webp'),
  riffaHero: require('../../assets/karabol/riffa-hero.webp'),
  furiaHero: require('../../assets/karabol/furia-hero.webp'),
  turboHero: require('../../assets/karabol/turbo-hero.webp'),
  // Venue scenes.
  stage: require('../../assets/karabol/stage.webp'),
  bar: require('../../assets/karabol/bar.webp'),
};
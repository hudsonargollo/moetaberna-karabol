// MOE TABERNA OPEN MIC character + scene art. RN's bundler needs static
// `require()` calls (no dynamic paths), so every asset is listed here once and
// imported by name. The crew is Moe's Motte: the bar's real owners, Eliana and
// El Pirata, in the bar's gold/magenta-on-black palette.
export const karabol = {
  // Brand marks (recreated from the bar's original Instagram logo).
  logo: require('../../assets/karabol/logo.webp'),
  wordmark: require('../../assets/karabol/wordmark.webp'),
  // The owners / Moe's Motte crew.
  crewLineup: require('../../assets/karabol/crew-lineup.webp'),
  elianaHero: require('../../assets/karabol/eliana-hero.webp'),
  elpirataHero: require('../../assets/karabol/elpirata-hero.webp'),
  heroBar: require('../../assets/karabol/hero-bar.webp'),
  // Venue scenes.
  stage: require('../../assets/karabol/stage.webp'),
  bar: require('../../assets/karabol/bar.webp'),
};
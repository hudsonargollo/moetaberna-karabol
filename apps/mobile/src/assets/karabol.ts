// MOE TABERNA OPEN MIC character + scene art. RN's bundler needs static
// `require()` calls (no dynamic paths), so every asset is listed here once and
// imported by name. The crew is Moe's Motte: the bar's real owners, Eliana and
// El Pirata, shown as the illustrated pose set (same cutouts the landing page
// uses) in the bar's gold/magenta-on-black palette.
export const karabol = {
  // Brand marks (recreated from the bar's original Instagram logo).
  logo: require('../../assets/karabol/logo.webp'),
  wordmark: require('../../assets/karabol/wordmark.webp'),
  openmic: require('../../assets/karabol/openmic-night.webp'),
  heroBar: require('../../assets/karabol/hero-bar.webp'),
  // The owners / Moe's Motte crew — isolated illustrated poses, 8 each.
  crew: {
    eliana: [
      require('../../assets/karabol/crew/eliana-01.webp'),
      require('../../assets/karabol/crew/eliana-02.webp'),
      require('../../assets/karabol/crew/eliana-03.webp'),
      require('../../assets/karabol/crew/eliana-04.webp'),
      require('../../assets/karabol/crew/eliana-05.webp'),
      require('../../assets/karabol/crew/eliana-06.webp'),
      require('../../assets/karabol/crew/eliana-07.webp'),
      require('../../assets/karabol/crew/eliana-08.webp'),
    ],
    elpirata: [
      require('../../assets/karabol/crew/elpirata-01.webp'),
      require('../../assets/karabol/crew/elpirata-02.webp'),
      require('../../assets/karabol/crew/elpirata-03.webp'),
      require('../../assets/karabol/crew/elpirata-04.webp'),
      require('../../assets/karabol/crew/elpirata-05.webp'),
      require('../../assets/karabol/crew/elpirata-06.webp'),
      require('../../assets/karabol/crew/elpirata-07.webp'),
      require('../../assets/karabol/crew/elpirata-08.webp'),
    ],
  },
  // Venue scenes.
  bar: require('../../assets/karabol/bar.webp'),
};
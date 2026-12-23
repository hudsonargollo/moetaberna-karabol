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
    // The two owners photographed together — a rotating pool for the spots that
    // show the crew as a pair rather than the greeter at the door.
    duo: [
      require('../../assets/karabol/crew/duo-01.webp'),
      require('../../assets/karabol/crew/duo-02.webp'),
      require('../../assets/karabol/crew/duo-03.webp'),
      require('../../assets/karabol/crew/duo-04.webp'),
      require('../../assets/karabol/crew/duo-05.webp'),
      require('../../assets/karabol/crew/duo-06.webp'),
      require('../../assets/karabol/crew/duo-07.webp'),
      require('../../assets/karabol/crew/duo-08.webp'),
    ],
  },
  // Venue scenes.
  bar: require('../../assets/karabol/bar.webp'),
  // The room, softened at bake time — react-native-web has no CSS filter for
  // <Image>, so the blur has to live inside the file.
  heroRoomBlur: require('../../assets/karabol/hero-room-blur.webp'),
  // Width ÷ height of each cutout above, measured from the files. react-native-web
  // has no Image.resolveAssetSource, and an <Image> with no width collapses, so a
  // figure that should fill its column needs its proportions stated up front.
  crewAspect: {
    eliana: [0.49, 0.438, 0.438, 0.422, 0.36, 0.467, 0.457, 0.367],
    elpirata: [0.587, 0.491, 0.479, 0.479, 0.368, 0.422, 0.489, 0.444],
    duo: [0.549, 0.562, 0.56, 0.558, 0.502, 0.52, 0.522, 0.481],
  } as Record<string, number[]>,
};
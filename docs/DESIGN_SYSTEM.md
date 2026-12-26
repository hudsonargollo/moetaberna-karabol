# Moe design system

Values live in `packages/shared/src/tokens.ts`. Change them there, then run `npm run tokens`
to rewrite `tokens.css` for the staff panel/TV board and the landing page.

- **Fonts:** Baloo 2 for titles and numbers, Manrope for text. In the guest app, import
  `Text` / `TextInput` from `components/Text`, not from `react-native`.
- **Colour:** text on gold, magenta, blue, success or danger is `onAccent` (dark), never white.
  Use `controlBorder` around anything you can type in or tap.
- **Targets:** 48px for guest buttons and fields, never under 44px.
- **Text:** nothing under 12px on a phone; the TV board scales from its root font size.
- **Corners:** 8 inputs and chips, 12 buttons and rows, 20 cards and sheets.
- **Motion:** 120 / 200 / 320 / 600 ms; honour reduced motion.

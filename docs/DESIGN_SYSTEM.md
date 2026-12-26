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

## Buttons

Guest app actions use `components/Button`, never a hand-styled `Pressable`.

- `primary` (gold): the one main action of a screen.
- `ghost` (outline): every other action. `tone` colours it when it belongs to a contestant or a mode.
- `text` (underlined): the quiet way out ("Ahora no", "Cerrar sesión"). Still 44px tall.

Cards, tabs, chips and list rows stay their own components and follow the same corners and targets.

## Copy

- Say each thing once per screen: no kicker or subtitle that repeats the heading, no sentence that repeats the button.
- One QR code and one "turn on sound" control on the TV at a time.

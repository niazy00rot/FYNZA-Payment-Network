# FYNZA design system

One product, two surfaces: the customer app (light, money-first) and the
operations console (dark, decision-first). Both read every value from this file.
Nothing on a screen may hardcode a duration, radius, colour or shadow. If a
value is missing, it is added here first.

## Type

IBM Plex Sans Arabic, tabular numerals for every amount (`.num`).
Scale (token / size / line-height / use):
`t-2xs` 10.5 / 14 · `t-xs` 11.5 / 16 · `t-sm` 12.5 / 18 · `t-base` 13.5 / 20
`t-md` 15 / 22 · `t-lg` 17 / 24 · `t-xl` 20 / 28 · `t-2xl` 24 / 30
`t-3xl` 30 / 36 · `t-4xl` 38 / 42 · `t-5xl` 52 / 52 (hero numerals only)
Weights: 400 body, 500 labels, 600 headings, 700 amounts and hero numbers.

## Space and radius

Space steps: 2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 56 (px).
Radius: `12` inputs and chips, `16` inner blocks, `22` cards (`--radius-card`),
`26` hero panels, `999` pills.

## Colour

Semantic only, never decorative by name:
`ink` text · `muted` secondary · `line` borders · `canvas` page
`brand` action · `success` money in · `danger` hold · `warn` review
Accents added for the showcase: `--accent-electric #00d9a3`,
`--accent-violet #6d4bff`, `--accent-amber #ffb020`.
Gradients: `--grad-money` (electric to violet) marks money in motion;
`--grad-hero` is the wallet hero surface. A gradient never fills a control that
is not about money or state.

## Elevation

`elev-1` resting card · `elev-2` raised block · `elev-3` hover and overlay.
Dark surfaces use `--ring-soft` instead of a shadow.

## Motion

Durations `--dur-1` 120ms press · `--dur-2` 220ms state · `--dur-3` 420ms panel
· `--dur-4` 900ms money. Easings `--ease-out` for arrivals, `--ease-spring`
for a number that just changed.
Only `transform` and `opacity` animate. Layout properties never animate.
Every animation must say something true about the money or the decision:
- `.aurora` — the wallet is alive, the surface behind the balance breathes.
- `.ribbon` — the week's split between money out and money in.
- `.flow-line` — money is travelling right now.
- `.pop` — this number changed just now.
- `.sheen` — a primary action that has just become available.
`prefers-reduced-motion` removes all of it; nothing is lost but the movement.

## Rules

1. One obvious thing to look at first on every page.
2. A hold stops the money dead: no animation continues through a hold.
3. Loading, empty and error states are designed, never left to text.
4. The console is dense but calm; the customer app is calm but alive.

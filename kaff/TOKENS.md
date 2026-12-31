# FYNZA tokens — the chosen direction

Three palettes, one structure. Vivid is the default; light and dark are the
customer's choice. Every number below is measured on the pair as it ships
(WCAG 2.1 relative luminance, `AA` = 4.5:1 for body text, `AA-large` = 3:1).

The alarm (a held transfer) is the same in all three palettes on purpose: a hold
must read identically whatever theme the customer chose, and it must survive a
greyscale screenshot.

## Vivid (default)

| role | foreground | background | ratio |
| --- | --- | --- | --- |
| body ink on card | #2B0A00 | #FFC53D | 11.61 |
| secondary ink on card | #4A1500 | #FFC53D | 9.51 |
| tertiary ink on card | #5A1B00 | #FFC53D | 8.36 |
| hero card figures | #FFF6EA | #C8163C | 5.40 |
| hero card meta | #FFEDE8 | #C8163C | 5.10 |
| primary button label | #FFFFFF | #C4123A | 6.01 |
| money in | #00532F | #FFC53D | 5.84 |
| body ink on field (darkest stop) | #2B0A00 | #FF6A00 | 6.38 |
| tertiary ink on field | #5A1B00 | #FF6A00 | 4.60 |
| review band | #7A3D00 | #FFE9A8 | 7.00 |
| alarm word / body | #FFFFFF | #8E0016 | 9.71 |
| alarm accent (no-money bar) | #FFD400 | #8E0016 | 6.79 |

Field: `linear-gradient(170deg,#FF9A1A,#FF7A00 46%,#FF6A00)`. Cards: mango
#FFC53D. Hero: pomegranate #C8163C. Alarm: #8E0016 → #6B0010.
Worst pair in the palette: 4.60:1 (tertiary ink on the darkest field stop).

## Light

| role | foreground | background | ratio |
| --- | --- | --- | --- |
| body ink on card | #2B1B12 | #FFFFFF | 16.56 |
| secondary ink on card | #6B5344 | #FFFFFF | 7.13 |
| tertiary ink on card | #7A6353 | #FFFFFF | 5.62 |
| primary button label | #FFFFFF | #C4123A | 6.01 |
| money in | #0B6B45 | #FFFFFF | 6.56 |
| review band | #7A3D00 | #FDEFD6 | 7.41 |
| body ink on field | #2B1B12 | #FFF6EA | 15.47 |

## Dark

| role | foreground | background | ratio |
| --- | --- | --- | --- |
| body ink on card | #FFF3E6 | #251A16 | 15.52 |
| secondary ink on card | #D9C3B2 | #251A16 | 10.02 |
| tertiary ink on card | #A89283 | #251A16 | 5.74 |
| primary button label | #FFFFFF | #C4123A | 6.01 |
| money in | #45E0A8 | #251A16 | 10.08 |
| review band | #FFC46B | #3A2614 | 9.11 |
| body ink on field | #FFF3E6 | #17100E | 17.20 |

## Colour is never the only signal

- A held transfer is a full-screen alarm: the word HELD / موقوف at display size,
  a solid accent bar, a hard stop on the coin arc, and the sentence "no money
  left your account" in a solid accent block. Every one of those survives
  greyscale.
- Settled carries the word, a tick and a receipt reference.
- Settled-with-a-review carries its own band and says the money moved, so it
  cannot be mistaken for the hold.

## Shape, type, motion

- Radii: 30 / 24 / 18 / 12, pills for controls. Cards are chunky and thick-edged.
- Type: Cairo (Arabic UI), Bricolage Grotesque (figures and display), Inter (Latin
  body). Figures are tabular and always isolated with `unicode-bidi:isolate`.
- Motion: one spring (`cubic-bezier(.34,1.56,.64,1)`) for anything a finger
  touches, one soft curve for the coin arc. Reduced motion removes both.

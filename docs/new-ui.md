# The new DevTrack look

DevTrack is moving from the pixel arcade style to a **night scene**: deep navy
in every theme, bold modern type, lit tier colours, and plenty of space. The
compare pages (`/compare`, `/compare/a-vs-b`) are the reference. Open them
before starting a page.

Pages are redesigned one at a time. Each lands on the `new-ui` branch, and all
of them ship together.

## Building blocks

- **Root.** Put `night.night` (from `@/components/night/night.module.css`) on
  the page's outermost element. It sets the background, the text colour, the
  typefaces and every token below. Use the `FullBleedAppShell` layout when the
  page should reach the window's edges.
- **Tokens.** Use these instead of fixed colours:
  - Surfaces: `--night` (page), `--panel` (cards), `--raised` and
    `--raised-hover` (buttons, tracks).
  - Text: `--white`, `--soft` (secondary text), `--ink` (text on white).
  - Lines: `--line` and `--rule`.
  - Tiers: `--bronze`, `--silver`, `--gold`, `--platinum`, `--diamond`,
    `--legend`. In TypeScript, use `BANDS` from
    `@/components/compare/arena/fighters`.
  - Two sides of a comparison: `--p1` and `--p2`.
  - Fonts: `--head` and `--body`. Never name a font in a page's CSS. The
    typefaces are chosen in `night.module.css` only.
- **Pieces in `night.module.css`.**
  - Text: `display`, `heading`, `title`, `kicker`, `lead`, `muted`, `number`.
  - Layout: `page`, `section`.
  - Surfaces: `panel`, `tile` (a panel you can click).
  - Controls: `button` plus `primary`, `input`.
  - Small parts: `face`, `chip` (set `--c`), `meter` (set `--v` and `--c`),
    `rows`.
- **Page styles.** Put a page's own styles in a CSS module next to its
  components. Start from the tokens, and copy the patterns from
  `components/compare/arena/*.module.css`.

## Rules

- **Type.**
  - Headings use `--head` at weight 800. Keep letter-spacing at -0.035em or
    looser, and always set `word-spacing: 0.08em` so words don't run
    together.
  - Body text is 17px on desktop and 15px on phones; the root sets this.
  - Use tabular numbers for anything that lines up in columns.
- **Old style.** Pages must not use:
  - the pixel font or the `font-pixel` class;
  - `px-frame`, `px-btn` or the scanline effects;
  - the arcade theme tokens (`var(--card)`, `var(--accent)` and the like).
    The night scene looks the same in all four themes.
- **Decoration.**
  - Glow is for lit things only (tiers, winners, the current player).
  - No decorative gradients on text.
  - Corner radius is 4 to 10px.
- **Phones.** Phones come first and must work at 320, 360, 390 and 412px
  wide:
  - No horizontal scrolling.
  - No text cut off with "…" when wrapping would fit.
  - Never a panel that scrolls inside itself unless it really is a long list.
  - Buttons at least 42px tall.
- **Desktop.** Check 1440×900 and 1280×720. Content stays readable: about 70
  characters per line.
- **States.** Every page has loading, empty and error states in the same
  look.
- **Accessibility.**
  - One `h1` per page.
  - Labels on all inputs, and a visible focus ring (the root sets it).
  - Respect reduced motion (the root handles transitions).
  - Keep the accessible names that the e2e tests use, or update the tests
    with your change.
- **Behaviour.** Keep data, routes, query strings, metadata and caching as
  they are. This is a redesign, not a rewrite. Don't add API calls, and don't
  add work on every request: the site runs on a small hosting plan.

## Checking a page

1. `PORT=<port> node scripts/dev-demo.mjs` (demo data, no accounts needed).
2. Screenshot it with Playwright:
   - Desktop at 1440×900 and 1280×720.
   - Phones with the iPhone SE, iPhone 13 and Galaxy S9+ device profiles, and
     at 360×640.
   - On every phone, check that `document.documentElement.scrollWidth` equals
     the window width, and that no panel scrolls inside itself.
3. Run `npx tsc --noEmit`, `npx eslint <files>`, `npx prettier --check <files>`
   and the vitest and Playwright tests for the page.

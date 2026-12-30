# Design — TinyASR Dictation project intro

## Direction
- Name: **Voice in the vault**
- Thesis: An offline dictation plugin belongs inside Obsidian's after-hours workspace. The page should feel like opening a clean, quiet vault with one live recording surface: obsidian-dark neutrals, one violet accent, typography that can carry both Latin and Persian, and real screenshots as the proof rather than illustration.
- Why this fits: The audience is Obsidian users who care about privacy, keyboard flow and local files. Showing the real sidebar panel and a live Persian/English transcript in a dark workspace communicates "this already works in my editor" before reading a feature list.
- Chosen by: Delegated by the user ("خودت بهترین را انتخاب کن"); agent chose the most distinctive direction furthest from the starter.
- Rejected options and why: see `_design/directions.html`:
  1. **Field notes** (editorial print, warm paper + ink + teal): clear and readable, but closer to the skill's starter fingerprint and less specific to a live audio tool.
  2. **Signal console** (brutalist terminal, monospace grid, acid green): distinctive and technical, but too cold and less inviting for Persian RTL reading and long-form copy.
  3. **Voice in the vault** (chosen): asymmetric product split + feature index, real screenshots, obsidian dark + violet, Space Grotesk + Vazirmatn.

## Fingerprint
- Layout archetype: Asymmetric split hero + numbered feature index + CSS pipeline board (not a three-card row).
- Type pairing: Space Grotesk (Latin) + Vazirmatn (Persian), both variable woff2, self-hosted (~136 KB total).
- Palette family: Obsidian charcoal/plum neutrals with one violet accent; light theme is a clean lavender-tinted white. One accent only; recording rose is semantic.
- Density and imagery: Balanced; real Obsidian screenshots (WebP with PNG fallback) + inline SVG waveform + HTML/CSS flow diagram.
- Motion: Transform-only hero lift/frame entrance, decorative waveform bars and scan line with a visible pause control, IntersectionObserver reveals; reduced-motion turns all off.
- Difference from starter/prior work: Differs in all five dimensions from the starter's `editorial column / serif + neutral sans / warm paper + teal / airy / one 300ms reveal`.

## Tokens
- Color light: `--bg #f7f4fb`, `--bg-soft #efebf7`, `--surface #ffffff`, `--text #1c1628`, `--muted #5d5472`, `--border #dcd5e8`, `--accent #6d28d9`, `--accent-contrast #ffffff`, `--code-bg #f0ecf7`, `--code-text #2a2140`.
- Color dark: `--bg #0d0b12`, `--bg-soft #120f1a`, `--surface #17131f`, `--surface-2 #1f1a2b`, `--text #f4f0fb`, `--muted #b7aec9`, `--border #2d2640`, `--border-strong #463a62`, `--accent #a78bfa`, `--accent-bright #c4b5fd`, `--accent-contrast #170f24`, `--code-bg #120e1b`, `--code-text #e6dcf8`.
- Contrast: Light body text #1c1628 on #f7f4fb ≈ 15:1; muted #5d5472 ≈ 6.1:1; primary button white on #6d28d9 ≈ 7.4:1. Dark text #f4f0fb on #0d0b12 ≈ 17:1; muted #b7aec9 ≈ 9:1; primary button #170f24 on #a78bfa ≈ 7.6:1. Non-text borders/focus use ≥3:1 against surfaces.
- Type: Space Grotesk 300–700 for Latin; Vazirmatn 100–900 for Persian. Body 16 px; display `clamp(2.5rem, 5.6vw, 4.9rem)`; Persian headings have looser line-height (1.3–1.4) and no negative tracking.
- Scale: `clamp()` fluid steps; spacing tokens via consistent `clamp(0.75rem, 3vw, 2.5rem)` rhythms; radius 8/12/18/999 px; shadow only on screenshot frames and flow board.
- Motion: `wave` 1.6 s, `pulse` 1.7 s, `scan` 2.4 s, hero entrance 700–850 ms, reveals 620 ms; all transform/opacity, paused by `#motion-toggle`, disabled by `prefers-reduced-motion`.
- Breakpoints: 1020 px (hero and two-column grids collapse), 820 px (nav wraps/scrolls, footer 2 columns), 560 px (single column, full-width buttons, code blocks compact).

## Layout
- Grid: 74 rem max width; hero 1 : 1.12 asymmetric split; feature rows `84px / 1fr`; showcase 0.82 : 1.18; how-it-works 1 : 1; install 1.32 : 0.88; status 1.1 : 0.9.
- Max width: 74 rem (`.wrap`).
- Section rhythm: `clamp(3.5rem, 7.5vw, 6.5rem)` block padding; alternating `--bg` and `--bg-soft` surfaces.
- Alignment: Logical start alignment; Persian page uses `dir="rtl"` and logical properties throughout.

## Components
- Buttons: 48 px min height, 12 px radius, primary accent fill, ghost bordered; focus-visible 3 px ring; active translateY(1px).
- Links: Body links underlined with accent decoration; nav/footer links are text; external links do not open new tabs.
- Cards: Sidebar cards and status cards only where grouping is real; feature section is a numbered index, not card soup.
- Forms: None.
- Navigation: Sticky translucent header; five section anchors; horizontally scrollable nav row on small screens.
- Theme toggle: 40×40 icon button, cycles explicit light/dark, persists in `localStorage("tinyasr-theme")`, boot script prevents flash; defaults to system when unset.
- Language switch: Crawlable `<a>` with `hreflang` and `lang`; English `./fa/`, Persian `../`; theme persists across the navigation.

## RTL
- Logical properties: `margin-inline`, `padding-inline`, `inset-inline`, `border-inline` everywhere; physical properties only where intentional: LTR code blocks (`direction: ltr; text-align: left`) and mirrored decorative arrow (`scaleX(-1)`).
- Mirrored elements: Arrow before "Install in Obsidian" points left on the Persian page; screenshot figures keep `direction: ltr` where needed; code blocks stay LTR.
- Persian type adjustments: `:lang(fa)` uses Vazirmatn, line-height 1.8–1.98, no letter-spacing, no italics, Persian digits in prose and step counters (`counter(step, persian)`).

## Motion
- One orchestrated moment: hero copy lifts in sequence (0–240 ms delays) while the screenshot frame settles; decorative waveform bars breathe and the engine scan line runs. A visible "Pause animation" button stops all decorative loops and persists the choice.
- Reduced motion: `prefers-reduced-motion: reduce` sets all animation/transition durations to ~0, disables reveals, and shows static waveform bars.

## Constraints
- What we deliberately did not do: No web fonts from a CDN or Google Fonts (self-hosted only); no analytics; no fake forms; no invented stars/downloads/testimonials; no autoplay video; no scroll-jacking; no framework/build step; no hiding content behind JS; no single-URL JS-only language toggle (two crawlable pages instead).

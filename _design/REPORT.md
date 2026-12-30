# Project intro site — delivery report

Date: 2026-12-30
Public URLs: https://narimankhaleghi.github.io/tinyasr-obsidian-plugin/ and https://narimankhaleghi.github.io/tinyasr-obsidian-plugin/fa/
Stack: vanilla HTML/CSS/JS, no build step, self-hosted fonts (Space Grotesk Latin, Vazirmatn subset), no third parties.
Direction: "Voice in the vault" (chosen by delegation; see `docs/DESIGN.md`).

## Static audit
Command: `python3 scripts/audit_site.py --root docs --strict`
Result: PASS — 0 failures, 0 warnings, 1 info (project-site robots.txt limitation documented in `docs/robots.txt`).
HTML validator (`html-validate@9.7.1`): 0 errors after fixing doctype case, inline styles and aria-label use.

## Lighthouse (local, 2026-12-30, lighthouse 12.8.2)
| Page | Mode | Perf | A11y | BP | SEO | LCP | CLS | TBT |
|---|---|---|---|---|---|---|---|---|
| / | mobile | 97 | 100 | 100 | 100 | 2.4 s | 0 | 0 ms |
| /fa/ | mobile | 98 | 100 | 100 | 100 | 2.4 s | 0 | 30 ms |
| / | desktop | 100 | 100 | 100 | 100 | 0.5 s | 0 | 0 ms |
| /fa/ | desktop | 100 | 100 | 100 | 100 | 0.6 s | 0 | 0 ms |

## Playwright matrix (`/tmp/opencode/plugin-test/site-verify.mjs`)
- 98/98 checks passed: 2 pages × 5 viewports (320, 360, 768, 1024, 1440 px) × 2 themes — no horizontal overflow, one h1, all images loaded, fonts applied (Vazirmatn on `/fa/`), no console/network errors.
- Interactions: theme toggle persists across reload and language navigation; language link switches `/` ↔ `/fa/` preserving theme; motion pause toggles animation and persists; copy button writes the real command to the clipboard.
- Skip link is the first focusable element and jumps to `#main`; reduced-motion disables animations; JavaScript disabled still renders full content and language links; 404 page works and is noindex.

## Not verified
- Field Core Web Vitals (no CrUX data).
- Social preview debuggers on the public URL (requires running external debuggers; Open Graph metadata is present and the 1200×630 JPEG cards exist).
- Lighthouse SEO score is a technical subset, not a ranking guarantee.

## Remaining manual step
- When accepted into Obsidian Community Plugins, replace the "Community Plugins listing — not listed yet" card in `docs/index.html` and `docs/fa/index.html` with a link to the listing (https://obsidian.md/plugins?id=tinyasr-dictation or the live URL) and update the FAQ paragraph.

## Anti-template check
Fingerprint differs from the skill starter in all five dimensions (asymmetric split + numbered index vs editorial column; Space Grotesk + Vazirmatn vs serif; obsidian dark + violet vs warm paper + teal; real screenshots + flow board vs no images; transform-only entrance + pausable loops vs one reveal).

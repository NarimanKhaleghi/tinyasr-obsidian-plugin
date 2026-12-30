# Release checklist

Status today: **pre-release 0.1.0**. Inside Obsidian 1.16.2 desktop on Linux the plugin now loads, downloads/verifies/caches models from the pinned GitHub URL, transcribes WAV files in English and Persian, shows RTL previews and inserts Markdown. Microphone dictation, Windows/macOS and mobile Obsidian have not been tested yet, so no version may be called "ready" or published to the Community Plugins directory.

## Every release

1. `npm run check` (lint, typecheck, unit, asset verification) is green locally and in CI.
2. Re-verify upstream at the pinned commit: licence text, `tinyasr_version()` (must be 10), model files unchanged (`node scripts/verify-assets.mjs`).
3. Update `CHANGELOG.md`; bump with `node scripts/version-bump.mjs X.Y.Z` (updates `manifest.json`, `package.json`, `versions.json`).
4. Build: `npm run build` → `main.js`, `manifest.json`, `styles.css`.
5. Install the three files into a scratch vault's config folder under `plugins/tinyasr-dictation/` and run `docs/TESTING.md` §Manual on at least Linux desktop and one phone.
6. `git tag X.Y.Z && git push origin X.Y.Z` → `release.yml` checks tag == manifest.version, verifies assets, and attaches the files to a GitHub Release.

## Before the first public release (blocking)

- [ ] Platform checklist run on Linux (microphone still pending), Windows, macOS, Android and iOS inside Obsidian; results in `docs/BENCHMARKS.md`
- [x] Persian recording transcribed and recorded (`fa` and `en-fa` packs, optional integration test + Obsidian desktop file path); still to do: Arabic, Russian, Chinese
- [ ] Owner decisions: plugin licence (`LICENSE`), final name and icon, the introduction text
- [ ] `README.md` lists only what the release contains

## Submitting to Obsidian Community Plugins (owner action)

The submission needs the owner's own account and policy acceptance; the plugin cannot do it for them.

1. Sign in at the Obsidian developer dashboard: <https://obsidian.md/develop>.
2. Connect the GitHub account and add the repository URL `https://github.com/NarimanKhaleghi/tinyasr-obsidian-plugin`.
3. Read and accept the developer policy and the automated checks (manifest fields, `main.js` present in the latest release, no `isDesktopOnly` violation, folder name == plugin id in the release zip, …).
4. Submit; respond to review feedback; watch the dashboard for acceptance.

Install path for users once accepted: Settings → Community plugins (disable Restricted Mode if on) → Browse → "TinyASR Dictation" → Install → Enable → choose a language and download its model.

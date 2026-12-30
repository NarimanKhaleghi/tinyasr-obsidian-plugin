# Contributing

Thank you for helping. A few rules keep this plugin trustworthy:

1. **Everything runs on the user's device.** No network calls except pinned model downloads; no analytics; no sending audio, transcripts or vault content anywhere.
2. **No Node or Electron APIs at runtime.** The plugin installs on phones and tablets (`isDesktopOnly: false`). ESLint blocks `node:*`, `electron`, `fs`, `path`, `child_process`, `os` under `src/`.
3. **Pin, verify, record.** Engine files come from one upstream commit recorded in `src/data/pins.json`; checksums live in `src/data/model-catalog.json`; both are checked in CI. Never depend on a branch.
4. **No hand-written language lists.** Run `node scripts/generate-model-catalog.mjs --upstream <pinned clone>` and commit the result.
5. **Untrusted transcript text** is set with `setText` / `textarea.value` only.
6. **Claims need evidence.** Do not mark a platform, format or language as tested without a recorded run (`docs/PLATFORM_SUPPORT.md`, `docs/BENCHMARKS.md`).

## Development

```bash
npm ci
npm run check
npm run ci:upstream && TINYASR_UPSTREAM=.ci-upstream npm run test:integration
npm run build
```

Install `main.js`, `manifest.json` and `styles.css` into `<config folder>/plugins/tinyasr-dictation/` of a test vault to try it. Pull requests need green CI; describe what you tested and where.

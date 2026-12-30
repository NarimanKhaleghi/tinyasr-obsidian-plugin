# AGENTS.md — guide for coding agents

You are continuing work on **TinyASR Dictation for Obsidian** (`tinyasr-dictation`). Read this before changing anything. The product specification lives in the project owner's document; this file is the stable engineering guide.

## Non-negotiable rules

1. **On-device only.** Audio, transcripts, note titles and vocabulary never leave the device. The only network use is downloading pinned model files.
2. **Mobile-compatible runtime.** No `node:*`, `electron`, native binaries or shell commands in `src/` (ESLint enforces it). Host capabilities are probed at run time (`src/platform/platform.ts`); never assume a desktop Chromium API exists in the mobile WebView.
   - **Documented exception (automatic system audio):** `src/capture/system-audio-capture.ts` probes the Obsidian desktop host's Electron bridge at runtime through `window.require("electron").remote` to register an audio-only loopback display-media handler. It imports nothing from Electron at build time, is wrapped in feature detection with a timeout, restores the handler after the call, and falls back to the regular `getDisplayMedia` share dialog when unavailable. This keeps the bundle mobile-safe and `isDesktopOnly: false`, while giving desktop users automatic whole-system capture. Do not extend this bridge to other features without the same guard/fallback discipline and an explicit decision record.
3. **One language per recognition.** TinyASR (ABI 10) rejects lists and empty languages. Automatic mode = tinylid first, map to an ASR code, then one session.
4. **Pin everything.** `src/data/pins.json` holds the upstream commit and the wasm hashes. `src/data/model-catalog.json` is GENERATED from the engine's own API — never hand-edit it or hardcode a language count.
5. **Verify before you load.** wasm is embedded only after a SHA-256 check; every model download is checked against the catalog; the engine checks the file format again.
6. **Transcript text is untrusted.** `setText` / `textarea.value` only; no `innerHTML`.
7. **Be honest about status.** "Built", "tested in Node", "tested in a Chromium harness", "tested inside Obsidian", "released", "submitted", "accepted" are different states. Never collapse them. Update `docs/PLATFORM_SUPPORT.md` and `docs/BENCHMARKS.md` with real runs only.

## Layout

```
src/main.ts                 plugin shell (Obsidian Plugin)
src/application/            DictationController: the state machine
src/capture/                microphone / system audio (incl. optional desktop loopback) / file adapters
src/audio/                  resampler, sanitiser, WAV
src/worker/                 protocol, dispatcher (shared), worker entry, host with inline fallback
src/engine/                 wasm binding, EngineCore (the C API), transcript reducer
src/models/                 catalog + LID mapping, downloader, IndexedDB store, model manager
src/markdown/               insertion through Editor/Vault APIs + live-inserter.ts (tracked range while speaking)
src/ui/, src/settings/      Obsidian UI (incl. panel-view.ts — the dedicated TinyASR sidebar tab)
src/data/                   pins.json, model-catalog.json, language-names.json (all pinned/generated)
src/generated/              BUILD OUTPUT, git-ignored (wasm base64, worker bundle string)
scripts/                    catalog generator, embed/build scripts, asset verifier, CI fetch
tests/unit|integration|e2e  see docs/TESTING.md
docs/                       ARCHITECTURE, RESEARCH, ENGINE_PROTOCOL, PLATFORM_SUPPORT, BENCHMARKS, TESTING, PRIVACY, RELEASE, DECISIONS/
```

## Commands

```bash
npm run check                                   # lint + typecheck + unit + asset checksums
npm run ci:upstream                             # sparse fetch of the pinned upstream (~80 MB) into .ci-upstream
TINYASR_UPSTREAM=.ci-upstream npm run test:integration
TINYASR_UPSTREAM=.ci-upstream npm run test:browser
npm run build                                   # regenerates src/generated/, then main.js
node scripts/generate-model-catalog.mjs --upstream <FULL pinned clone>   # only when the pin changes
```

## Changing the TinyASR pin

1. Update `tinyAsrCommit` and the wasm hashes in `src/data/pins.json`.
2. Re-read `include/tinyasr.h` and `include/tinylid.h` at the new commit; update `src/engine/tinyasr-wasm.ts`, `engine-core.ts` and `docs/ENGINE_PROTOCOL.md` if the ABI changed; adjust `engineAbiVersion`.
3. Regenerate the catalog and names; run `npm run check`; re-check the licence (`docs/DECISIONS/0008-licenses.md`); update `THIRD_PARTY_NOTICES.md` and `CHANGELOG.md`.

# ADR 0001 — Runtime and Worker

**Status:** accepted · **Date:** 2026-12-30

## Context
Community-plugin installs deliver only `main.js`, `manifest.json` and `styles.css`. The engine is WebAssembly (SIMD128) and must run off the main thread. Obsidian's Content-Security-Policy is not under the plugin's control and differs between desktop (Electron) and the mobile WebViews; `SharedArrayBuffer` cannot be assumed.

## Options
1. Inline the worker script as a string, start it from a Blob URL, fall back to the main thread when that fails.
2. Ship the worker and wasm as release assets and fetch them lazily.
3. A Node/Electron sidecar (desktop only).

## Decision
**Option 1.** `scripts/build-worker.mjs` bundles `src/worker/engine-worker.ts` into one classic-script string inside `main.js`; `scripts/embed-assets.mjs` embeds both pinned wasm builds as base64 (SHA-256 verified at build time). `createEngineHost()` starts a classic Blob Worker and waits for `READY`; if construction throws, the worker errors, or no answer arrives within 10 s, the same `EngineDispatcher` runs inline on the main thread and the diagnostics record why. The **single-thread** build is used; the relaxed-SIMD build is tried first and the plain one is the fallback.

## Evidence
- 105 community plugins start Blob workers; `obsidian-caissa` ships an inlined engine this way and reports it works on desktop and mobile. `bz-reader` reports module workers refused on mobile and falls back — which is why the fallback is mandatory, not optional.
- Browser harness (`tests/e2e`): Chromium 143, Blob worker, `READY` in 73 ms, `crossOriginIsolated: false`, transcription correct.

## Consequences
- `main.js` is ≈ 2.5 MB (2.36 MB of it the two wasm builds). Accepted: no runtime download, ABI locked to the adapter, offline after the model download.
- On hosts that refuse the worker, inference runs on the main thread with yields between calls; the UI may stutter and the settings say so.
- Real Obsidian iOS/Android verification of the worker path is still outstanding (see PLATFORM_SUPPORT.md).

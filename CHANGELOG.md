# Changelog

All notable changes to TinyASR Dictation are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow SemVer.

## [Unreleased]

### Added
- Bilingual project intro site in `docs/` (English `/` and Persian `/fa/`) with real Obsidian screenshots, an architecture flow board, install/FAQ sections, self-hosted fonts, light/dark themes, reduced-motion support and complete metadata (OG images, sitemap, manifest, 404). Deploy from `main` → `/docs` on GitHub Pages; the Community Plugins listing link is marked as pending until acceptance.
- Dedicated **TinyASR sidebar tab** (`tinyasr-panel`): status pill, language picker, Microphone / System audio input switch, per-source device picker with refresh, main dictate button, live transcript with `dir="auto"`, output destination and live-insert toggle, target-note indicator, quick file/model cards and drag-and-drop zone; opened from a ribbon icon or the **Open TinyASR panel** command.
- **Live insertion while speaking**: committed text rewrites its tracked range in the active note as you talk (cursor/end modes), falls back to review with a notice if the note is closed or edited, leaves no duplicate review prompt on success, and **Cancel** removes exactly the text inserted by that session.
- **Audio and video file transcription**: `mp4`, `m4v`, `mov`, `mkv`, `webm`, `ogv`, `3gp`, `ts` and related containers are decoded through `decodeAudioData` (audio-track extraction + 16 kHz resampling), selectable in the picker, accepted by the panel drop zone and vault context menu; unsupported containers (AVI/MPEG/WMV) report a clear message. Added `kind` (audio/video) metadata to decoded results.
- **Automatic whole-system audio** on Obsidian desktop: optional runtime Electron loopback (`setDisplayMediaRequestHandler` with audio-only `getDisplayMedia`, no share dialog or screen video), with fallback to the share dialog and selectable loopback/monitor inputs; new `microphoneDeviceId`, `systemAudioDeviceId`, `inputSource` and `liveInsert` settings (schema v2) with panel/settings controls.
- Status-bar control showing Ready / Preparing / Recording with elapsed time / Finishing / Transcribing % / Downloading % / Review; click or keyboard activates start/stop or opens the review window.
- “Dictation control” setting: Ribbon and status bar, Ribbon only, Status bar only, or Commands only.
- “Start / stop dictation” command with default hotkey Ctrl/Cmd+Shift+D; the ribbon icon now toggles start/stop too.
- Quick setup section at the top of Settings: current language, one-click download/prepare of its model, all models, and Start dictation.
- Editor context menu entries for start/stop dictation and inserting the last transcript.
- RTL handling in the dictation window (`dir="auto"` on the live draft and preview textarea).
- Persian integration test (optional, gated on `TINYASR_PERSIAN_AUDIO`) and settings migration tests; verified Persian end-to-end with real `fa` and `en-fa` packs in Obsidian 1.16.2.
- `docs/ROADMAP.md`: comparison with Speech Kit and prioritized feature plan.

### Fixed
- Active-note resolution now latches the last Markdown note and keeps working while focus is in the TinyASR sidebar panel; target capture and insertion no longer depend on the panel being a Markdown view.
- Clicking Cancel/Stop during preparation no longer leaves a dangling capture handle (a capture that resolves after cancel is closed immediately).
- Unknown file extensions are rejected with the format message before probing for a decoder, so the error is consistent on hosts without `AudioContext`.
- Plugin could fail to load in Obsidian with `TypeError: Illegal invocation`: capability detection now probes `AudioContext.prototype.audioWorklet` with `in` instead of invoking the Web IDL getter on the prototype.
- Install-progress and model-manager modals threw `DOMException` because multiple CSS classes were passed to Obsidian's single-token `addClass()`; each class is now added separately.
- The install-progress modal stayed open after a model finished downloading or a transcription failed; it now closes on completion and on error.
- An engine startup failure no longer aborts `Plugin.onload()`; the plugin stays available with a notice so Settings/Diagnostics and retry remain reachable.
- `scripts/fetch-upstream-ci.sh` resolved `pins.json` through a bare relative path, which broke `require()` in Node; CI fetch now also includes `tinypar.tpar.gz`.
- `tests/e2e/browser-worker-harness.mjs` imported the fixture helper from the wrong directory and relied on a non-declared Playwright package; Playwright is now a devDependency and an optional `PLAYWRIGHT_CHROMIUM_EXECUTABLE` override can use system Chrome.
- `npm run typecheck` failed on a fresh checkout because git-ignored generated modules did not exist yet; `scripts/ensure-generated.mjs` writes placeholders that `npm run build` replaces.

## [0.1.0] — 2026-12-30 (pre-release)

### Added
- TinyASR engine (upstream commit `c2e03f2`, ABI 10) running from an embedded, SHA-256-verified WebAssembly build in a Blob-URL Web Worker, with an inline main-thread fallback.
- 38 model packs / 94 languages and variants generated from the engine's own language API, with English and native names.
- Microphone dictation with live draft, review window and insertion at the cursor, end of note, clipboard or a new note.
- Audio file transcription (WAV natively; MP3/M4A/OGG/WebM through the device decoder) from the vault file menu or a file picker.
- Automatic language detection with tinylid: installed-model candidates, confidence threshold, fallback language and visible notices.
- Model manager: download with progress and cancel, SHA-256 verification, IndexedDB cache, delete per model or all.
- Context bias from a custom list of names and terms (note title only with opt-in).
- Experimental system-audio capture on desktop with a real audio-track check.
- Settings in two levels, CSS-variable themed UI, recording pill for desktop and mobile.
- CI: lint, typecheck, unit tests, build with embedded wasm, checksum verification of all 43 pinned assets, integration tests against the real engine, and a Chromium Web Worker harness.

### Not yet done
- No test run inside Obsidian on any platform; no release published; not submitted to Community Plugins.
- Only English has an automated audio sample.

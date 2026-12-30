# Changelog

All notable changes to TinyASR Dictation are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow SemVer.

## [0.1.1] — 2026-12-30

### Changed
- Removed the optional Electron runtime bridge for system-audio capture. The plugin now uses only standard Web APIs (`getUserMedia` / `getDisplayMedia`) plus selectable loopback/monitor audio inputs, so it can remain `isDesktopOnly: false` without Node/Electron API usage in the shipped bundle.
- Updated manifest/metadata: clear action-oriented description, `minAppVersion` set to `1.5.0` (validated on Obsidian 1.16.2 Linux; older versions not claimed as tested), and `versions.json` aligned.
- Embedded the TinyASR Apache-2.0 license text in the generated `main.js` banner and clarified that the plugin's MIT license does not cover third-party embedded/downloaded materials.
- Hardened engine startup/restart: a missing engine no longer creates an invalid model-manager state; diagnostics and retry remain available and failures surface as user notices.
- CI/release now use `npm ci` and enforce that the built `main.js` contains no Node/Electron runtime API usage.

### Fixed
- Corrected outdated release/documentation claims (Obsidian 1.16.2 Linux was tested; GitHub releases exist; only a limited language sample set is accuracy-tested).
- System-audio UI/settings text now matches the actual Web-API/loopback capture routes.

## [0.1.0] — 2026-12-30

### Added
- TinyASR engine (upstream commit `c2e03f2`, ABI 10) running from an embedded, SHA-256-verified WebAssembly build in a Blob-URL Web Worker, with an inline main-thread fallback.
- 38 model packs / 94 languages and variants generated from the engine's own language API, with English and native names.
- Microphone dictation with live draft, review window and insertion at the cursor, end of note, clipboard or a new note.
- Audio file transcription (WAV natively; other formats through the host `AudioContext` decoder, depending on host codec support) from the vault file menu or a file picker.
- Audio and video file transcription paths for common containers where the host can decode the audio track (for example MP4/MKV/WebM/MOV), with a clear error for unsupported containers/codecs.
- Automatic language detection with tinylid: installed-model candidates, confidence threshold, fallback language and visible notices.
- Model manager: download with progress and cancel, SHA-256 verification, IndexedDB cache, delete per model or all.
- Context bias from a custom list of names and terms (note title only with opt-in).
- System/tab audio capture through standard Web APIs where supported, plus selectable loopback/monitor audio input capture; no Node/Electron APIs.
- Dedicated TinyASR sidebar panel, status-bar/ribbon controls, and live insertion into the active note while speaking.
- Settings in two levels, CSS-variable themed UI, recording indicator.
- CI: lint, typecheck, unit tests, build with embedded wasm, checksum verification of pinned assets, integration tests against the real engine, and a Chromium Web Worker harness.

### Validation / limitations
- Validated in Obsidian 1.16.2 on Linux (desktop). Other platforms/Obsidian versions have not been runtime-validated in this release.
- Automated/real-engine audio validation covered a limited sample (including English and Persian samples); not all 94 catalog languages have been accuracy-tested.
- Mobile Obsidian is not a validated target for system-audio capture; microphone/file transcription depends on host WebView capabilities.

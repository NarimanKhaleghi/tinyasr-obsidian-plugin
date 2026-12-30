# Roadmap and comparison with Speech Kit

Research notes from reviewing [`brittain9/speech-kit-obsidian-plugin`](https://github.com/brittain9/speech-kit-obsidian-plugin)
(plugin id `local-dictation`, version `2026.12.1`, commit `66a0be7` on 2026-12-30) against TinyASR Dictation.

## What Speech Kit does (and what we can borrow)

Speech Kit is a local-first speech and language toolkit built as a TypeScript Obsidian plugin **plus a native Rust
sidecar** (`isDesktopOnly: true`). Its main user-facing capabilities:

| Area | Speech Kit | TinyASR Dictation today | Can a pure WASM/community plugin do it? |
|---|---|---|---|
| Live microphone dictation | Yes, streaming or batch models | Yes, plus direct live insertion into the active note (default) and optional review-before-insert | Done |
| Audio / video files | MP3, WAV, M4A, FLAC, MP4, MOV, MKV, WebM; streaming decode | WAV natively; MP3/M4A/OGG/FLAC/WebM and MP4/MOV/MKV/WebM/3GP audio tracks via the device decoder; file picker + panel drag-and-drop | Done for the formats Chromium/Electron decodes; AVI/MPEG/WMV give a clear conversion hint |
| YouTube captions | Paste link, import captions with timestamps | No | Technically possible, but it is network-dependent and outside the offline/local-audio scope |
| System audio / meetings | Mic + system audio, speaker labels, saved recordings | Automatic whole-system capture on desktop (runtime Electron loopback, no share dialog), share-dialog / loopback-device fallback, device picker; optional WAV recording per dictation | Speaker labels need a diarization model; not planned for 0.x |
| Global shortcut / tray / menu bar | Native sidecar + OS portal (works while another app has focus) | Obsidian command with default hotkey `Ctrl/Cmd+Shift+D` (works while Obsidian has focus) | **No**: Community plugins cannot use Node/Electron or register OS-wide shortcuts without a native component, and the plugin is `isDesktopOnly: false` |
| One-click controls | Ribbon / status bar / both / commands only | Dedicated sidebar tab + ribbon, status bar, both, or commands only | Done |
| Status bar | Status-bar button with Dictate/Stop/Retry | Status bar shows state and elapsed time; click starts/stops or opens review | Done; a context menu on the status bar could be added |
| Setup | First-run wizard, model manager | Quick setup section in Settings: language, one-click model download, start dictation; full model manager | Mostly done; a first-run modal wizard would be a nicer first experience |
| Model manager | Per-model size, licence, language coverage, install/remove | 38 packs / 94 languages, size, language list, install/delete, SHA-256 pinning, IndexedDB cache | Done |
| Language options | Dictation language, auto detect, per-feature coverage | Manual language or automatic detection (tinylid), regional tags, preferred script variants | Done; quick language switch is the next usability win |
| Customization | Hide optional tools, choose control, transcript formatting, pause thresholds, timestamps | Paragraphing, beam width, timestamps (files), custom vocabulary, review window on/off, insert mode | Some advanced formatting options could be exposed |
| Translation / read aloud / AI presets | Local translation (Firefox/MT), TTS, Ollama/remote AI presets | Not offered | Separate product scope; would need much larger models and is not planned |
| Mobile | Not supported | Designed for mobile (`isDesktopOnly: false`), not device-tested yet | Keep the mobile-friendly WASM design |

Speech Kit's native design lets it own OS integrations, a Rust engine and many extra models. TinyASR Dictation's
advantage is the opposite trade-off: one embedded, checksum-pinned WebAssembly engine, no sidecar, no native
install, smaller scope and mobile-compatible code. We should borrow **UX patterns** (controls, setup, status
feedback, output options) rather than copy heavy features that would break that trade-off.

## Done in this iteration (0.1.0 pre-release)

- Fixed the Obsidian load crash (`TypeError: Illegal invocation` in capability detection) and the modal
  `addClass` DOM exception that broke model downloads.
- Added a **status bar control** that shows Ready / Preparing / Recording (with elapsed time) / Finishing /
  Transcribing % / Downloading % / Review, is clickable and keyboard-accessible, and opens the review window.
- Added the **Dictation control** setting: Ribbon and status bar / Ribbon only / Status bar only / Commands only.
- Added a **Start / stop dictation** command with default hotkey `Ctrl/Cmd+Shift+D`; the ribbon now toggles too.
- Added **Quick setup** at the top of Settings: current language, one-click download/prepare of that language's
  model, all models, and Start dictation.
- Added **editor context menu** entries (start/stop dictation; insert last transcript when available) alongside
  the existing vault audio-file menu and file picker.
- Added **RTL support** in the dictation window (`dir="auto"` on the live draft and preview textarea, plus the
  existing `unicode-bidi: plaintext` CSS).
- Verified **Persian** end-to-end with the real engine in Obsidian 1.16.2 (both `en-fa` and `fa` packs, default
  download URL, RTL preview, Markdown insertion). `en-fa` is the default pack for both `en` and `fa` because it is
  the smallest pack covering each, so one download covers both priority languages.
- Fixed CI: typecheck now generates placeholder declarations for git-ignored generated files, Playwright is a
  devDependency with an optional system-Chrome override, the browser harness import path is correct, and the CI
  upstream fetch includes `tinypar.tpar.gz`.

## Done in the panel/live/system-audio iteration

- Added the **dedicated TinyASR sidebar tab** (`src/ui/panel-view.ts`): status pill, language picker, input source
  switch with per-source device picker, large dictate button, live transcript with RTL support, destination/live
  insertion controls, target-note hint, file/model cards and drag-and-drop zone.
- Added **live insertion** (`src/markdown/live-inserter.ts`): committed text rewrites a tracked editor range while
  speaking, falls back safely on edit/close, suppresses a duplicate review dialog, and explicit Cancel removes the
  inserted session text. Verified with Persian fake-mic and real system-audio playback in Obsidian 1.16.2.
- Added **audio/video files**: picker accepts video containers, `decodeAudioData` extracts and resamples the audio
  track, panel drop zone and vault context menu accept video too; MP4 via picker and MP3/MP4 via drop were verified
  in Obsidian 1.16.2 with real Persian speech; AVI reports a clear decode error.
- Added **automatic whole-system audio** on Obsidian desktop via the host's Electron loopback handler (audio-only
  `getDisplayMedia`), with the share dialog and selectable loopback/monitor inputs as fallbacks. Verified in
  Obsidian 1.16.2 on Linux/PipeWire by playing a real Persian WAV through the system sink and getting a live
  transcript inserted into the active note.
- Active-note resolution is latched independently of sidebar focus; settings schema v2 adds input source, device
  ids and live insertion; unit tests cover migration and media classification.

## Prioritized plan

### P1 — next usability wins (small, self-contained)

1. **Quick language switch**: a command/menu (and maybe a status-bar context menu) to switch between the last
   used languages (e.g. Persian ↔ English) without opening Settings; optionally remember language per vault.
2. **First-run setup modal**: when no language model is installed, show a small wizard (choose language →
   download with progress → short microphone/file test). The Settings "Quick setup" block already contains the
   pieces.
3. **Microphone test / level meter**: device enumeration and selection are now done in the panel/settings; a
   live input-level meter would still help users check the chosen mic before dictating.
4. *(Done)* **Live insertion mode**: streaming into the active editor is now the default for cursor/end modes;
   review-first remains available by turning the setting off (or choosing new note/clipboard).
5. **Better download resilience**: show download speed/ETA, remember and offer a mirror URL on repeated failure,
   and allow resuming/retrying without losing the selected language.
6. **Persian UI strings**: at least the commands, settings headings and dictation window in Persian when
   Obsidian's UI language is Persian (Obsidian plugins commonly localize via `moment.locale()`/Obsidian language).

### P2 — deeper features (medium effort)

7. **Transcript formatting options**: choose join style (space / new line / new paragraph) and pause lengths for
   smart paragraphs, similar to Speech Kit's formatting controls; expose the existing tinypar behavior better.
8. *(Done)* **Video containers and drag-and-drop**: MP4/MOV/MKV/WebM/3GP audio tracks decode via the host
   decoder, and audio/video files can be dropped on the TinyASR panel.
9. **Batch transcription**: select multiple vault audio files and append transcripts into one note or separate
   notes, with a queue.
10. **Editor selection actions**: insert/replace at cursor, insert above/below, and a command to re-insert the last
    transcript at the current cursor. (Replacing a selection must remain opt-in because the spec says a selection
    is never overwritten by default.)
11. **Timestamps options**: wall-clock vs elapsed, interval/frequency controls, session header (Speech Kit style).
12. **Status bar context menu**: right-click / long-press for Start, Stop, Review, Change language, Open models.

### P3 — evaluate later / explicitly out of scope for 0.x

- **OS-wide global shortcut and tray/menu-bar control**: requires a native sidecar or Electron access; conflicts
  with `isDesktopOnly: false` and the no-Node/Electron rule. Document as an Obsidian limitation unless a separate
  desktop-only companion is ever built.
- **Local translation, read-aloud TTS, AI cleanup presets, YouTube captions**: separate features with larger
  models/network dependencies; keep TinyASR focused on offline dictation and file transcription.
- **Speaker labels / meeting diarization**: needs additional models and output formats; revisit after the core
  platforms (Windows/macOS/Android/iOS and microphone) are tested.

## Acceptance criteria for the next milestone

- Linux desktop: microphone dictation and all insertion modes exercised inside Obsidian, not only WAV files.
- Persian and English: quick switch command, RTL insertion, and automatic language detection tested in Obsidian.
- One additional desktop platform (Windows or macOS) and at least one mobile device run through
  `docs/TESTING.md`, with results recorded in `docs/BENCHMARKS.md`.
- CI green on push/tag, release assets downloadable and installable from the GitHub Release.

# TinyASR Dictation for Obsidian

**Offline speech-to-text inside Obsidian, powered by [TinyASR](https://github.com/dkaraush/tinyasr) running as WebAssembly on your device.** Dictate with your microphone or transcribe audio files into your Markdown notes — no cloud service, no account, no audio leaving your computer or phone.

> **Status: pre-release (0.1.0).** The engine, the model pipeline and the plugin code are tested in Node, a Chromium Worker harness, and — for audio-file transcription, model download/cache and Markdown insertion — inside **Obsidian 1.16.2 desktop on Linux**. Microphone dictation, Windows/macOS and mobile Obsidian have not been tested yet. See [Platform support](docs/PLATFORM_SUPPORT.md) for exactly what has and has not been run.

## What it does

- **Microphone dictation** — speak; the draft text appears live in the dictation window; review, edit, then insert at the cursor, append to the note, copy, or create a new note. Start or stop from the ribbon, the status bar, the command palette, or the default hotkey **Ctrl/Cmd + Shift + D**.
- **Audio files** — WAV, and MP3 / M4A / OGG / WebM when the device's decoder supports them, from the vault's file menu or a file picker, with progress and cancel.
- **94 languages and variants** — every code the pinned TinyASR release offers (Persian, English, Arabic with 12 dialects, Chinese Simplified/Traditional, Japanese, Kurdish Kurmanji/Sorani, Uzbek in three scripts…), searchable by English or native name. The list is generated from the engine itself, not hand-written.
- **Automatic language detection** — optional; the first seconds of speech pick the language among the models you have installed, with a configurable confidence threshold and fallback.
- **Status-bar control and quick setup** — the status bar shows the current state (ready, recording with elapsed time, transcribing or downloading %) and toggles dictation on click; Settings opens with a Quick setup block for choosing the language and preparing its model in one click.
- **Persian / RTL ready** — Persian (`fa`) and English (`en`) are both covered by the default `en-fa` pack (one download); the dictation window renders right-to-left text correctly, and the model has been verified with real Persian speech inside Obsidian.
- **On-device only** — no telemetry, no analytics; the only network traffic is downloading the model files you choose, each verified against a pinned SHA-256.
- **Experimental system audio** on desktop, where the browser engine allows sharing a tab's or screen's audio; it tells you plainly when no audio track was shared.

## How it works

```mermaid
flowchart LR
    mic[Microphone / file] --> rs[Resample to 16 kHz] --> w[Worker: TinyASR wasm]
    w --> t[Live draft] --> review[Review & edit] --> note[Markdown note]
    idb[(IndexedDB model cache)] --> w
    net[Pinned model files<br/>SHA-256 checked] --> idb
```

The recogniser runs in a Web Worker when Obsidian's host allows one and on the main thread otherwise (the settings' diagnostics tell you which). Models are downloaded once, cached in IndexedDB and reused offline. Only the model of the language you use is downloaded (≈ 29–38 MB), plus a 2 MB voice-activity model shared by all languages; automatic detection adds a 4 MB model and paragraphing a 0.7 MB model.

## Install

### From Community Plugins

Not yet submitted. Once accepted: Settings → Community plugins → Browse → “TinyASR Dictation”.

### Manual (pre-release build)

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest GitHub Release](https://github.com/NarimanKhaleghi/tinyasr-obsidian-plugin/releases) (or build them: `npm ci && npm run build`).
2. In your vault, open the config folder (Settings → About → “Open config folder”; it is `.obsidian` unless you changed it) and create `plugins/tinyasr-dictation/`.
3. Copy the three files there, then enable “TinyASR Dictation” under Settings → Community plugins.

## Quick start

1. Open **Settings → TinyASR Dictation**, pick your language, and click **Manage languages and models → Download** (or just start dictating: the model downloads the first time).
2. Open a note, place the cursor where the text should go, and run **TinyASR: Start dictation** from the command palette (or the microphone icon in the ribbon on desktop).
3. Speak. A recording pill shows the elapsed time; tap it or run **Stop dictation** when done.
4. The dictation window shows the final text for editing. Choose **Insert at cursor**, **Append to note**, **Copy to clipboard**, **New note**, or **Discard**.

To transcribe a file: right-click an audio file in the vault and choose **Transcribe with TinyASR**, or run **TinyASR: Transcribe audio file**. Right-click inside the editor for the TinyASR start/stop and “insert last transcript” actions.

### Languages

The language list comes from the model files themselves at the pinned TinyASR commit. Several languages share one model (for example `en-fa` recognises English and Persian); the manager shows which, and you can choose a different model for a language when more than one exists. Some languages exist in several spellings (Uzbek Latin/Cyrillic, Chinese Simplified/Traditional, Norwegian Bokmål/Nynorsk) — the settings let you pick the preferred one, which is also what automatic detection uses.

The automatic detector recognises a few languages no model can transcribe yet (Catalan, Nepali, Swahili, Tagalog); in that case the plugin falls back to your fallback language and tells you.

### What goes over the network

| Data | Sent anywhere? |
|---|---|
| Audio (microphone, system audio, files) | **No** |
| Transcripts, note titles, note content, custom vocabulary | **No** |
| Model file names (as download URLs) | Yes — to `raw.githubusercontent.com` (or a mirror you set) |

See [docs/PRIVACY.md](docs/PRIVACY.md).

## System audio — experimental

Capturing the sound of other apps depends on the browser engine, the operating system and ticking “Share audio” in the system dialog. On desktop Chromium-based Obsidian it can work for a browser tab or a screen; on Obsidian mobile there is no API for it, so the option is not shown. The plugin checks that an audio track really arrived and otherwise releases everything and points you to the microphone or a file. It is labelled experimental everywhere it appears.

## Platform status

| | Linux | Windows | macOS | Android | iOS |
|---|---|---|---|---|---|
| Tested inside Obsidian | 🟡 1.16.2: engine, model download/cache, WAV file transcription, review/insert (no mic test yet) | ❌ not yet | ❌ not yet | ❌ not yet | ❌ not yet |

What *has* been verified: the real engine, a real model and a real recording in Node and in a Chromium Web Worker on Linux. Details and the per-capability matrix: [docs/PLATFORM_SUPPORT.md](docs/PLATFORM_SUPPORT.md).

## Known limitations

- No background recording: on mobile, locking the screen or leaving the app ends the dictation.
- Live dictation needs the device to keep up; on a slow phone pieces of audio may be skipped (the review window says so).
- Large files are decoded in one step; the default limit is 120 minutes (Settings → Advanced).
- Automated audio tests cover English and (optionally, when a Persian sample is supplied) Persian; the other languages are selectable from the generated catalog but have not been tested with recordings in this repository.
- OS-wide global hotkeys and a system tray/menu-bar control are not possible in a pure Obsidian community plugin; the hotkey works while Obsidian is focused.
- Microphone dictation, Windows/macOS, and mobile Obsidian have not been tested inside Obsidian yet (WAV transcription, model download/cache, Persian RTL preview and insertion have).
- Accuracy on upsampled 8 kHz audio is lower than on 16 kHz recordings.

## Troubleshooting

- **“Microphone permission was denied”** — allow microphone access for Obsidian in the system settings, or transcribe a file instead.
- **A model does not download** — check the connection; a mirror can be set under Settings → Advanced (the files are still checked against the pinned checksum).
- **The interface stutters while dictating** — the engine is probably running on the main thread; see Settings → Advanced → Diagnostics, and copy the diagnostics when reporting a problem.
- **“This device's WebAssembly has no SIMD support”** — the engine cannot run on this WebView.

## Development

```bash
npm ci
npm run check                 # lint, typecheck, unit tests, asset checksums
npm run ci:upstream           # fetch the pinned upstream files CI needs (~80 MB)
TINYASR_UPSTREAM=.ci-upstream npm run test:integration
TINYASR_UPSTREAM=.ci-upstream npm run test:browser   # Blob Worker in headless Chromium
npm run build                 # main.js (embeds the SHA-256-verified wasm)
```

Roadmap and Speech Kit comparison: [docs/ROADMAP.md](docs/ROADMAP.md) · architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · decisions: [docs/DECISIONS](docs/DECISIONS) · engine protocol: [docs/ENGINE_PROTOCOL.md](docs/ENGINE_PROTOCOL.md) · research log: [docs/RESEARCH.md](docs/RESEARCH.md) · contributing: [CONTRIBUTING.md](CONTRIBUTING.md) · guide for coding agents: [AGENTS.md](AGENTS.md).

## Licence

The plugin code is distributed under the licence in [LICENSE](LICENSE). TinyASR (library and models) is Apache-2.0 by Dmytro Karaush / Telegram Messenger; it is not affiliated with this plugin. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

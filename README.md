# TinyASR Dictation for Obsidian

**Offline speech-to-text inside Obsidian, powered by [TinyASR](https://github.com/dkaraush/tinyasr) running as WebAssembly on your device.** Dictate with your microphone or transcribe audio files into your Markdown notes — no cloud service, no account, no audio leaving your computer or phone.

**Project intro page:** source in [`docs/index.html`](docs/index.html) (English) and [`docs/fa/index.html`](docs/fa/index.html) (Persian). Once GitHub Pages is enabled from `main` → `/docs`, it is published at <https://narimankhaleghi.github.io/tinyasr-obsidian-plugin/> and <https://narimankhaleghi.github.io/tinyasr-obsidian-plugin/fa/>.

> **Status: pre-release (0.1.0).** The engine, the model pipeline and the plugin code are tested in Node, a Chromium Worker harness, and inside **Obsidian 1.16.2 desktop on Linux** (engine/worker, model download/cache, audio and video file transcription, microphone dictation with a test audio device, automatic whole-system audio capture with real playback, live insertion into the active note and Persian RTL). Windows/macOS and mobile Obsidian have not been tested yet. See [Platform support](docs/PLATFORM_SUPPORT.md) for exactly what has and has not been run.

## What it does

- **Dedicated TinyASR sidebar tab** — a right-sidebar panel with a status pill, language picker, **Microphone / System audio** input switch, input-device picker, main dictate button, output destination (cursor / end / new note / clipboard), live transcript, quick file/model cards and a drop zone. Open it from the ribbon or **TinyASR: Open TinyASR panel**. Everything drives the same state machine as the ribbon, status bar and hotkey, so the current input and state are visible in one place.
- **Microphone dictation with live insertion** — committed text is written directly into the active note while you speak (default on for “At the cursor” and “At the end”). Explicit Cancel removes exactly what this session inserted; if the note is closed or edited inside the inserted range, live insertion stops cleanly and the full transcript opens for review instead. Turn live insertion off to review first, then insert at the cursor, append, copy or create a new note. Start or stop from the ribbon, the panel, the status bar, the command palette, or **Ctrl/Cmd + Shift + D**.
- **Audio and video files** — pick or **drag and drop** an audio file (WAV, MP3, M4A/AAC, OGG/Opus, FLAC, WebM) or a video file (`mp4`, `m4v`, `mov`, `mkv`, `webm`, `ogv`, `3gp`, `ts` and related containers) onto the panel or click “Transcribe a file”. The audio track is extracted by the host media decoder (`decodeAudioData`) and resampled to 16 kHz on-device; formats the decoder cannot demux (typically AVI/MPEG/WMV) fail with a clear, actionable message instead of recording silence. Vault audio/video files also have **Transcribe with TinyASR** in their context menu.
- **Automatic whole-system audio** — on Obsidian desktop (Electron) the System audio input captures all playback from the computer directly, with no screen-share dialog and no screen video; on hosts without that bridge it falls back to the share dialog, and you can also choose a specific loopback/monitor input (Monitor of…, Stereo Mix, virtual cable) in the panel or settings.
- **94 languages and variants** — every code the pinned TinyASR release offers (Persian, English, Arabic with 12 dialects, Chinese Simplified/Traditional, Japanese, Kurdish Kurmanji/Sorani, Uzbek in three scripts…), searchable by English or native name. The list is generated from the engine itself, not hand-written.
- **Automatic language detection** — optional; the first seconds of speech pick the language among the models you have installed, with a configurable confidence threshold and fallback.
- **Status-bar control and quick setup** — the status bar shows whether the input is the mic or system audio and the current state (ready, recording with elapsed time, transcribing or downloading %) and toggles dictation on click; Settings opens with a Quick setup block for choosing the language and preparing its model in one click.
- **Persian / RTL ready** — Persian (`fa`) and English (`en`) are both covered by the default `en-fa` pack (one download); the panel transcript, live draft and review window render right-to-left text correctly, and the model has been verified with real Persian speech inside Obsidian.
- **On-device only** — no telemetry, no analytics; the only network traffic is downloading the model files you choose, each verified against a pinned SHA-256.

## How it works

```mermaid
flowchart LR
    mic[Microphone / system audio / audio-video file] --> rs[Resample to 16 kHz] --> w[Worker: TinyASR wasm]
    w --> t[Live text + panel transcript] --> live[Live insertion] --> note[Markdown note]
    w --> review[Review & edit] --> note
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
2. Open a note, place the cursor where the text should go, and open the **TinyASR** panel from the ribbon (or run **TinyASR: Open TinyASR panel**). Pick **Microphone** or **System audio**, choose the language and input device, then press **Dictate into note** (or use the ribbon/status bar/hotkey).
3. Speak. A recording pill shows the elapsed time; the panel shows the active input, state and live transcript. With live insertion on (default), committed text appears in the active note while you speak; press **Stop dictating** (or the pill) when done.
4. With live insertion on, the note is left in place with no extra dialog; **Cancel** removes the text inserted in this session. With live insertion off, the review window opens for editing and **Insert at cursor / Append to note / Copy / New note / Discard**.

To transcribe audio or video: drag a file onto the **TinyASR** panel, click **Transcribe a file**, right-click a vault audio/video file and choose **Transcribe with TinyASR**, or run **TinyASR: Transcribe audio or video file**. Right-click inside the editor for the TinyASR start/stop and “insert last transcript” actions.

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

## System audio

On **Obsidian desktop** the default **System audio** input captures the whole computer's playback automatically: the plugin asks Obsidian's built-in Electron host for a loopback audio stream (audio-only `getDisplayMedia` via the host's display-media request handler), so no screen-share dialog appears and no screen video is recorded. This was verified on Linux with PipeWire: a real playback (`pw-play`) of a Persian WAV was captured and transcribed live into the active note. It is an optional, runtime-probed desktop capability — the plugin does not import Node/Electron at build time and still falls back cleanly when the host does not provide it.

Fallbacks: if automatic loopback is unavailable, the plugin opens the screen/tab share dialog and explains that “Share audio” must be enabled; if you prefer or the dialog offers no audio, pick a loopback/monitor input (PulseAudio/PipeWire “Monitor of…”, Windows “Stereo Mix”, a virtual cable) under the panel's device picker or **Settings → TinyASR → Input → System audio input**. On Obsidian mobile there is no system-audio API, so the option is not useful there. If no audio track arrives, everything is released and you are told why.

## Platform status

| | Linux | Windows | macOS | Android | iOS |
|---|---|---|---|---|---|
| Tested inside Obsidian | 🟢 1.16.2: engine/worker, model download/cache, WAV/MP3/MP4 audio-video transcription, sidebar panel, microphone dictation with a test audio device, automatic whole-system audio with real playback, live insertion/cancel, Persian RTL | ❌ not yet | ❌ not yet | ❌ not yet | ❌ not yet |

What *has* been verified: the real engine, a real model and a real recording in Node and in a Chromium Web Worker on Linux, plus the Obsidian 1.16.2 desktop flows above. Details and the per-capability matrix: [docs/PLATFORM_SUPPORT.md](docs/PLATFORM_SUPPORT.md).

## Known limitations

- No background recording: on mobile, locking the screen or leaving the app ends the dictation.
- Live dictation needs the device to keep up; on a slow phone pieces of audio may be skipped (the review window says so).
- Large files are decoded in one step; the default limit is 120 minutes (Settings → Advanced).
- Video support uses the host media decoder, which handles MP4/MOV/MKV/WebM/3GP audio tracks but not every container; AVI/MPEG/WMV fail with a clear message suggesting conversion to MP4 or MKV. Video is muted visually — only the audio track is transcribed.
- Automated audio tests cover English and (optionally, when a Persian sample is supplied) Persian; the other languages are selectable from the generated catalog but have not been tested with recordings in this repository.
- OS-wide global hotkeys and a system tray/menu-bar control are not possible in a pure Obsidian community plugin; the hotkey works while Obsidian is focused.
- Windows/macOS and mobile Obsidian have not been tested inside Obsidian yet. Automatic whole-system audio relies on the desktop Electron host's loopback support; on other hosts the share dialog or a loopback device is used.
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

# Platform support — honest status

Rule from the specification: "required" means we commit to engineering and testing effort, **not** that support is claimed without a test inside Obsidian on that platform. So far only desktop Linux Obsidian 1.16.2 has been tested, and only the file-transcription path.

| Capability | Linux | Windows | macOS | Android | iOS |
|---|---|---|---|---|---|
| Engine (wasm, SIMD128) | **tested in Obsidian 1.16.2** (relaxed SIMD, ABI 10, worker mode) | code complete · untested | code complete · untested | code complete · untested | code complete · untested |
| Web Worker (Blob URL) | **tested in Obsidian 1.16.2** (worker mode) | untested | untested | untested | untested (inline fallback exists) |
| Microphone | code complete · untested | untested | untested | untested | untested |
| Audio file (WAV) | **tested in Obsidian 1.16.2** with the 33.6 s Harvard fixture | untested | untested | untested | untested |
| Audio file (MP3/M4A/OGG/WebM via decoder) | untested — depends on the WebView's decoder | untested | untested | untested | untested |
| Manual language | **tested in Obsidian 1.16.2** (`en` and `fa`, packs `en-ru-uk`, `fa`, `en-fa`) | — | — | — | — |
| Automatic language (tinylid) | verified in Node (English, p = 0.976) · untested in Obsidian | — | — | untested on device (memory) | untested on device (memory) |
| Review + insert Markdown | **tested in Obsidian 1.16.2** (append to note, English and Persian; UI modals opened without errors) | untested | untested | untested | untested |
| Status bar, ribbon, commands, context menus | **exercised in Obsidian 1.16.2** (state text, toggle visibility, hotkey registered, editor/file menu items) | untested | untested | untested | untested |
| Persian / RTL insertion | **tested in Obsidian 1.16.2** with real `fa` and `en-fa` packs on a Persian recording: RTL preview (`dir=auto`, `direction: rtl`), text order and Markdown insertion verified | — | — | — | — |
| System audio | experimental · untested | experimental · untested | experimental · untested | not offered | not offered |
| Background / locked screen | out of scope for 0.x | out of scope | out of scope | out of scope | out of scope |

## What has actually been run

| Environment | What | Result |
|---|---|---|
| Linux x86-64, Node 24 | real wasm + real `en-ru-uk` pack + 33.6 s English WAV: streaming, file API, tinylid, dispatcher protocol | pass (`tests/integration`) |
| Linux x86-64, Node 24 | real wasm + real `fa` and `en-fa` packs + 14.3 s Persian TTS WAV: tinylid Persian (p=0.97), file transcription with both packs | pass (`tests/integration/persian.test.ts`) |
| Linux x86-64, Chromium 143 headless | Blob-URL Worker handshake + streaming through the protocol | pass (`tests/e2e`) |
| Linux x86-64, Obsidian 1.16.2 desktop | plugin load, model download from the pinned GitHub URL + checksum + IndexedDB cache, English and Persian WAV file transcription, RTL review/insert, status bar states, quick setup, settings and model-manager modals | pass |

## Needed to change the matrix

For each platform: install the release files in a real Obsidian on that OS, then run `docs/TESTING.md` §"Manual platform checklist" and record device, OS, Obsidian version, plugin version and outcomes in `docs/BENCHMARKS.md`.

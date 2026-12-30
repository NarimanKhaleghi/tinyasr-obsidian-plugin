# Privacy

**Audio is recognised on your device.** The TinyASR engine runs as WebAssembly inside Obsidian; nothing is sent to a server for recognition.

| Data | Leaves the device? | Where it goes / stays |
|---|---|---|
| Microphone / system audio | **No** | main thread → engine host (Worker or main thread) → discarded, unless "Keep recordings" is on (then a WAV is written to a vault folder you choose) |
| Audio files you transcribe | **No** | read from the vault or the file picker, decoded in memory, discarded |
| Transcripts | **No** | shown in the review window; inserted where you choose; the last transcript is kept in memory for "Insert last transcript" until the plugin unloads |
| Note titles (context bias) | **No** | only if you turn on "Also use the note title"; passed to the engine on the device |
| Custom names and terms | **No** | stored in the plugin settings (`.obsidian/plugins/tinyasr-dictation/data.json`) and passed to the engine on the device |
| Settings | **No** | `.obsidian/plugins/tinyasr-dictation/data.json` |
| Model downloads | **Download only** | GET requests to `raw.githubusercontent.com/dkaraush/tinyasr/<pinned commit>/…` (or the mirror you configured). The request contains the file name only. |

There is **no telemetry, no analytics, no crash reporting**. The plugin makes exactly one kind of network request: fetching a model file it has not got yet, checked against a SHA-256 recorded in the plugin.

Model files are cached in Obsidian's IndexedDB for this app, not in your note folders, so they are not synchronised with your vault.

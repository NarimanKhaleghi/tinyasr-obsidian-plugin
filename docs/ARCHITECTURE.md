# Architecture

TinyASR Dictation runs the TinyASR speech recogniser as WebAssembly on the user's device. Audio, transcripts and
note content never leave the device; the only network use is downloading pinned model files.

```mermaid
flowchart TD
    UI[Obsidian UI<br/>commands · ribbon · recording pill · dictation window · settings] --> C[DictationController<br/>state machine]
    C --> CAP[Capture adapters<br/>microphone · system audio (experimental) · file]
    CAP --> RS[LinearResampler<br/>device rate → 16 kHz mono]
    RS --> HOST[EngineHost<br/>Worker (Blob URL) or inline]
    HOST --> DISP[EngineDispatcher<br/>the protocol, once]
    DISP --> CORE[EngineCore<br/>TinyASR wasm: models · session · file · tinylid]
    DISP --> RED[TranscriptReducer<br/>commit / replace / partial]
    MM[ModelManager<br/>download · SHA-256 · cache · load] --> IDB[(IndexedDB<br/>decompressed packs)]
    MM --> HOST
    C --> INS[Markdown inserter<br/>Editor.replaceRange / Vault.create]
    CAT[model-catalog.json<br/>generated from the engine] --> MM
    CAT --> C
```

## Layers

| Layer | Files | Responsibility |
|---|---|---|
| Plugin shell | `src/main.ts` | lifecycle, commands, ribbon, file-menu, settings tab, engine host creation |
| Application | `src/application/controller.ts` | one state machine: `idle → preparing → recording → finalizing → preview`, `idle → transcribing → preview`; target note + cursor tracking; bounded audio queue; automatic language detection with fallback |
| Capture | `src/capture/*` | microphone (`getUserMedia` + AudioWorklet or ScriptProcessor), system audio (`getDisplayMedia`, checks for a real audio track), files (WAV parser or `decodeAudioData`) |
| Audio | `src/audio/*` | downmix, sanitise (NaN/Inf/clamp), resample to 16 kHz with a block-boundary-exact streaming resampler, WAV read/write |
| Engine host | `src/worker/*` | Blob Worker with handshake and inline fallback (`worker-client.ts`), the single request/response protocol (`protocol.ts`, `engine-dispatcher.ts`) |
| Engine | `src/engine/*` | wasm memory helpers, `EngineCore` (the C API of ABI 10), transcript reducer |
| Models | `src/models/*` | catalog and language mapping, downloader with checksum, IndexedDB cache, model manager |
| Output | `src/markdown/inserter.ts` | cursor / end / clipboard / new note through public Obsidian APIs only |

## Invariants

1. **One language per recognition.** A session or file job always receives exactly one engine code. Automatic mode asks tinylid first (`tinylid_detect` with the codes of the installed packs), maps its answer to an ASR code, and only then starts the session.
2. **The engine runs off the main thread when the host allows it.** A Blob Worker is started and must answer `READY`; otherwise the same dispatcher runs inline and the diagnostics say so.
3. **The transcript is untrusted text.** It is rendered with `setText`/`textarea.value`; ESLint forbids `innerHTML`.
4. **Only pinned bytes run.** The two wasm builds are embedded after SHA-256 verification; every model download is checked against the catalog's SHA-256 before it is stored or loaded; the engine validates model files again on load.
5. **Nothing is typed into a note while the user speaks.** Live text stays in the plugin window; insertion happens after review (or, if the user turned the review off, once at the end).
6. **Resources are released.** Streams, tracks, AudioContexts, Blob URLs, sessions and the worker are freed on stop, cancel, error and unload.

## Generated artefacts

| File | Produced by | From |
|---|---|---|
| `src/data/model-catalog.json` | `scripts/generate-model-catalog.mjs` | the engine's own `tinyasr_lang*` / `tinylid_language` over the 38 packs of the pinned commit |
| `src/data/language-names.json` | `scripts/generate-language-names.mjs` | `Intl.DisplayNames` + 13 overrides for engine-specific codes |
| `src/generated/wasm-base64.ts` | `scripts/embed-assets.mjs` (build step, git-ignored) | the pinned `tinyasr.wasm` and `tinyasr-relaxed.wasm`, SHA-256 checked |
| `src/generated/worker-source.ts` | `scripts/build-worker.mjs` (build step, git-ignored) | `src/worker/engine-worker.ts` bundled to one classic script string |

## Settings

Basic: language mode, language, fallback language + confidence, review window, insertion default, new-note name
and folder. Models: manager, paragraphs, speed/accuracy, preferred script spelling. Microphone: raw vs browser
processing, keep recordings (off), system audio (experimental). Vocabulary: optional context bias (names and
terms; the note title only with opt-in). Privacy: storage use, delete all. Advanced (collapsed): mirror URL,
maximum file length, main-thread engine, timestamps, diagnostics.

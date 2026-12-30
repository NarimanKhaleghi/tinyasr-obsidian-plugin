# Testing

## Automated

| Suite | Command | What it proves | Needs |
|---|---|---|---|
| Unit | `npm test` | resampler (rates, tone, streaming == whole file), sanitation, WAV parser (16/8/24/32-bit, float), transcript reducer semantics, catalog integrity (checksums, unique codes, names, LID→ASR mapping) | nothing |
| Integration | `TINYASR_UPSTREAM=<pinned checkout> npx vitest run tests/integration` | the **real** wasm, the real `en-ru-uk` pack and the real fixture through `EngineCore` and `EngineDispatcher`: streaming events, file API with timestamps, tinylid, one-language rule, cancel, reload, dispose | the pinned upstream files (≈ 80 MB: `bash scripts/fetch-upstream-ci.sh .ci-upstream`) |
| Persian integration (optional) | `TINYASR_UPSTREAM=<…> TINYASR_PERSIAN_AUDIO=/path/persian.wav npx vitest run tests/integration/persian.test.ts` | real `fa` and `en-fa` packs transcribe a Persian recording; tinylid detects Persian; Persian joining and punctuation are intact | pinned checkout plus `models/fa.tzf.gz`, `models/en-fa.tzf.gz` and a mono 16 kHz Persian WAV |
| Browser harness | `TINYASR_UPSTREAM=<…> node tests/e2e/browser-worker-harness.mjs` | the Worker bundle starts from a Blob URL in Chromium, shakes hands, and transcribes through the protocol with transferred buffers | Playwright Chromium |
| Assets | `node scripts/verify-assets.mjs` | every catalog checksum matches the pinned upstream files | network or `--upstream` |
| CI | `.github/workflows/ci.yml` | lint, typecheck, unit, build (with embedded wasm), asset verification, integration, browser harness | — |

Mocks are not used for the engine anywhere. The Obsidian API is not simulated either: UI, capture and insertion are covered by the manual checklist below, not by automated tests.

## Obsidian desktop checks run for this 0.1.0 iteration (Linux 1.16.2)

- **Panel/media:** real file picker → MP4 video → Persian transcript in the review dialog → “Append to note”;
  drag-and-drop MP3 and MP4 onto the panel → Persian transcript → Discard; AVI rejected with a clear conversion
  message; console error list empty.
- **Whole-system audio:** `System audio → Automatic — whole system audio (no dialog)`; played `fa.wav` with
  `pw-play`; committed Persian text appeared in the active note while recording; stopping left the full transcript
  in the note with no review modal; live transcript and status pill returned to Ready.
- **Microphone + live insertion cancel:** Obsidian launched with `--use-file-for-fake-audio-capture=fa.wav`;
  panel microphone source, Persian text appeared in the note while speaking; clicking the panel Cancel link
  removed exactly the inserted text, returned to idle, and opened no modal.

These checks used Obsidian's own runtime (not a browser mock) through its debugging port; the direct Electron
loopback path in `system-audio-capture.ts` and the fake-device flags were part of the test setup.

## Manual platform checklist

Run on each target with the release files installed in a real Obsidian. Record results in `docs/BENCHMARKS.md`.

1. Load the plugin; open Settings → TinyASR → Advanced → Diagnostics: note `Engine: worker|inline`, SIMD mode, ABI.
2. Download the `en-ru-uk` model from the model manager; note time and that progress and cancel work.
3. Restart Obsidian with the network disabled; transcribe a copy of the fixture WAV (fetched by `npm run fixture`) → text contains "chicken leg".
4. Transcribe a WAV from the vault via the file context menu.
5. Microphone: allow, dictate 30 s, stop, review, insert at cursor / end / clipboard / new note.
6. Switch to a different note while recording, stop: the review window asks where to insert; nothing lands in an unrelated note.
7. Persian: install `fa` or `en-fa`, dictate (or transcribe a Persian WAV), insert — preview must be right-to-left and text order and joining intact. (File transcription path passed on Linux desktop in Obsidian 1.16.2; microphone still to be checked.)
8. Automatic mode: install tinylid, speak English then (with the pack installed) another language; observe the detected-language label and the fallback notice.
9. Cancel mid-recording and mid-file; confirm the recording pill disappears and a new dictation can start.
10. Memory: a 30-minute file; observe the app stays responsive and does not crash.
11. Mobile only: lock the phone during recording, return — the session must end safely (no background recording is promised).
12. Unload the plugin while recording; re-enable and dictate again.

## Language matrix

One valid, redistributable sample per catalog language is **not** available yet. English is covered by the fixture; Persian was checked manually with a synthetic TTS recording (both `en-fa` and `fa` packs) and has an optional integration test when `TINYASR_PERSIAN_AUDIO` is supplied. The other 92 codes are "selectable, untested". Add samples under `tests/fixtures/` with their licence recorded in `tests/fixtures/README.md`.

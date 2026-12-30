# Benchmarks

All numbers are **measurements on the development sandbox** unless a row says otherwise. The sandbox is a shared Linux x86-64 VM — not a phone, not a laptop; treat the figures as lower bounds on speed and re-measure on real devices. Upstream's own figures (≈ 39× real time on a Galaxy Z Fold7, ≈ 120× on an Apple M5 Pro) are the vendor's and are not reproduced here.

Fixture: `tests/fixtures/harvard-osr_us_000_0010_8k.wav` — 33.62 s English, 8 kHz mono (upsampled to 16 kHz). Model `en-ru-uk` (31.9 MiB download). Greedy decoding (beam 1).

## 2026-12-30 — sandbox

| Setting | Value |
|---|---|
| Device / OS | shared VM, Linux x86-64, Node 24.24 / Chromium 143 headless |
| Engine | TinyASR `c2e03f2`, ABI 10, single thread |
| Model / language | `en-ru-uk` / `en` |

| Path | Build | Inference | RTF | Speed |
|---|---|---|---|---|
| Streaming (0.5 s chunks, Node) | SIMD128 | 24.2 s | 0.721 | 1.4× |
| Streaming (Node) | relaxed SIMD | 15.5 s | 0.461 | 2.2× |
| Streaming (Chromium Worker, 0.5 s chunks) | relaxed SIMD | 17.4 s | 0.518 | 1.9× |
| File API (Node) | SIMD128 | 3.1 s | 0.093 | 10.7× |
| File API (Node) | relaxed SIMD | 1.6 s | 0.049 | 20.3× |

| Step | Time |
|---|---|
| Worker init + wasm instantiate (Chromium) | 73 ms |
| `tinyasr_load` (36.5 MiB decompressed pack) | 274–359 ms |
| tinylid `detect` on 33 s (first 30 s used) | 0.9 s relaxed / 2.0 s SIMD128 |
| gunzip of the pack | ≈ 0.3 s |

Memory: Node process RSS 268 MiB after one pack + VAD + tinylid and both paths (includes gunzip buffers). Upstream states ≈ 120 MiB per loaded model.

Transcript (both builds identical): "The birch canoes lit on the smooth planks. Blue the sheet to the dark blue background. It is easy to tell the depth overwhelm. These days a chicken leg is a rare dish. Rice is often served in round bowls. The juice of lemons makes fine punch. The box was thrown beside the park truck. The hobbes are fed chopcorn and garbage. Four hours of study work faced us. A large size and stalking is hard to sell."

Reference (Harvard sentences): "The birch canoe slid on the smooth planks. Glue the sheet to the dark blue background. It's easy to tell the depth of a well. These days a chicken leg is a rare dish. Rice is often served in round bowls. The juice of lemons makes fine punch. The box was thrown beside the parked truck. The hogs were fed chopped corn and garbage. Four hours of steady work faced us. A large size in stockings is hard to sell."

No WER/CER is claimed: the input is 8 kHz telephone-band audio upsampled, which is below the model's 16 kHz training rate.

## 2026-12-30 — Persian (synthetic TTS sample)

`fa.wav` — 14.28 s, 16 kHz mono, Persian text synthesized with `edge-tts` (`fa-IR-DilaraNeural`) on the sandbox,
then resampled with ffmpeg. This verifies the script, RTL output and joining; it is not a human-recording
benchmark and no WER/CER is claimed for real Persian speech.

| Setting | Value |
|---|---|
| Device / OS | shared VM, Linux x86-64, Node 24 |
| Engine | TinyASR `c2e03f2`, ABI 10, relaxed SIMD |
| Packs | `en-fa` (28.7 MiB download) and `fa` (34.2 MiB download) |
| tinylid | `fa`, p = 0.970 |
| File API, both packs together (Node) | 3.25 s total for 14.28 s audio |
| Obsidian 1.16.2 desktop | real `en-fa` download from the pinned GitHub URL, RTL preview (`direction: rtl`), appended into an open note correctly |

Transcripts from the Node integration run:

- `en-fa`: «سلام امروز هوا بسیار خوب است من در حال نوشتن یک یادداشت در برنامه ابسیدین هستم و می‌خواهم متن فارسی را با دیکته وارد کنم. این یک آزمایش برای پشتیبانی کامل از زبان فارسی است.»
- `fa`: same sentence, with «اپسیدین» instead of «ابسیدین» (transliteration of Obsidian).

## Not yet measured

Real-device load time, RTF, peak memory and 30/60-minute stability on Android, iOS, Windows and macOS; human recordings in Persian, Arabic, Russian and Chinese; microphone latency and accuracy; beam 4 vs beam 1 quality. Add rows here with device, OS, Obsidian version and plugin version when measured.

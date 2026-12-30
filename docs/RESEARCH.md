# Research log — TinyASR for an Obsidian plugin

Research date: **2026-12-30**. Upstream state verified at commit [`c2e03f26442ab2e4b9e14c3919a85eede2f86d84`](https://github.com/dkaraush/tinyasr/commit/c2e03f26442ab2e4b9e14c3919a85eede2f86d84) (2026-12-29). Re-verify every item below before a release; upstream moves quickly (the licence changed one day before this audit).

## 1. Target repository

`https://github.com/NarimanKhaleghi/tinyasr-obsidian-plugin` existed and was **empty** (GitHub API: `409 Git Repository is empty`). Default branch `main`. The project was started from scratch in it.

## 2. TinyASR upstream facts (at the pinned commit)

| Item | Finding | Evidence |
|---|---|---|
| Licence | **Apache-2.0** for the library *and* the model files. Changed from GPL-3.0 on 2026-12-29 (commit `ded454f`); a day earlier (`8bdecc4`) an app-store exception was added. | `LICENSE`, `Cargo.toml` (`license = "Apache-2.0"`), README §Licence |
| Engine version | `tinyasr_version()` returns **10** (API + model file version). | `include/tinyasr.h`, measured in PoC |
| One language per session | `tinyasr_session_new` / `tinyasr_file_new` take **exactly one** code; `NULL`, `""` or a list (`"en,ru"`) returns `NULL` with a reason. Commit `39021c5` (2026-12-23) removed multi-language sessions. | header; PoC negative tests |
| Language list source | `tinyasr_lang_count()` / `tinyasr_lang(m, i)` — the engine names its pack's languages; the library "knows none of its own". | header; catalog generator |
| Audio contract | mono float32, 16 kHz, `[-1, 1]`. Not thread-safe per object. | header |
| Runtime | `web/tinyasr.wasm` (SIMD128, single thread, import `env.now` only) and `web/tinyasr-relaxed.wasm` (relaxed SIMD, "the same results", faster). Threaded builds `tinyasr-mt*.wasm` need `SharedArrayBuffer` + cross-origin isolation. | `web/build.sh` |
| Models | `models/*.tzf.gz`: **38 packs**, 28.7–37.9 MiB gzipped, gunzipped to ~33–40 MiB. Plus `silero_vad.onnx.gz` (1.9 MiB, needed by every pack), `tinylid.bin.gz` (3.9 MiB), `tinypar.tpar.gz` (0.7 MiB). | catalog |
| ASR languages | **94 codes** (not 74/75/78): base languages plus script/dialect variants such as `ar-EG`, `ar-Levantine`, `ar-Gulf`, `zh-Hans`/`zh-Hant`, `no-Bokmål`/`no-Nynorsk`, `uz-Latn`/`uz-Cyrl`/`uz-Latin-Russian`, `ja-Hira`/`ja-Kana`, `ku-Kurmanji`/`ku-Sorani`, `sr_latn`. | `src/data/model-catalog.json` |
| tinylid | **79 classes**: 78 languages + `other`. Eight codes it knows are not ASR codes: `no`, `uz`, `zh` (base of ASR variants), `ca`, `ne`, `sw`, `tl` (no pack has them). | catalog `stats.lidOnlyCodes` |
| Event protocol | `push`/`finish` return a JSON array: `commit` (append words), `replace` (tinypar second pass replaces all words), `partial` (`open`+`tail`, replaces the previous partial), `eou`. Words carry `text/start/end/join`. | header; reducer |
| File API | `tinyasr_file_new/push/next/finish/progress/position`; pieces are `{"text","start","end","join"}` words. Bounded memory (~2–3 MiB) per the header. | header; PoC |
| Context bias | `tinyasr_session_set_context(title, description, caption, score)` — raw text, common words filtered. | header |
| Hosted files | `raw.githubusercontent.com/dkaraush/tinyasr/<commit>/…` is immutable and sends `access-control-allow-origin: *`. | curl |

## 3. Measured behaviour of the pinned build (PoC, this sandbox)

Sandbox: Linux x86-64, Node 24.24, shared CPU (not a phone). Fixture: 33.6 s English Harvard sentences, 8 kHz → 16 kHz. Model `en-ru-uk`.

| Build | Streaming RTF | File API RTF | tinylid (33 s) | Model load |
|---|---|---|---|---|
| `tinyasr.wasm` (SIMD128) | 0.721 (1.4× real time) | 0.093 (10.7×) | 2.0 s | 281 ms |
| `tinyasr-relaxed.wasm` | 0.461 (2.2×) | 0.049 (20×) | 0.9 s | 274 ms |
| Chromium 143 Worker, relaxed | 0.518 (1.9×) | — | — | 359 ms |

Transcript (relaxed build, identical to the plain one): *"The birch canoes lit on the smooth planks. Blue the sheet to the dark blue background. It is easy to tell the depth overwhelm. These days a chicken leg is a rare dish. Rice is often served in round bowls. The juice of lemons makes fine punch. The box was thrown beside the park truck. The hobbes are fed chopcorn and garbage. Four hours of study work faced us. A large size and stalking is hard to sell."* — on upsampled 8 kHz audio; see `docs/BENCHMARKS.md` for the caveats.

tinylid on the same audio: `en` p = 0.976 (`tinylid_detect` among `en,ru,uk,fa,ar,zh,es,de,fr`).

Process RSS after loading one pack + VAD + tinylid and running both paths: 268 MiB (Node; includes gunzip buffers). Upstream states ~120 MiB in RAM per model.

## 4. Obsidian host facts

| Item | Finding | Evidence |
|---|---|---|
| Plugin delivery | Community installs deliver `main.js`, `manifest.json`, `styles.css` only; no sidecar files. | Obsidian docs; plugin guidelines |
| Web Workers | **105 community plugins** create workers from Blob URLs (`new Worker(URL.createObjectURL(new Blob([source])))`). `obsidian-caissa` ships a 1.5 MB engine inlined this way and states it "works in Electron and on mobile". `bz-reader`, tested on real devices, reports the opposite for **module** workers on mobile ("mobile CSP historically does not accept blob workers") and falls back to the main thread there. | GitHub code search; the two repositories' source |
| Decision taken | Try a **classic** Blob worker with a handshake; on any failure run the same code inline. Both paths share `EngineDispatcher`. | ADR-0001 |
| Origin | Workers report `location` = `blob:app://obsidian.md/<uuid>` on desktop. | bz-reader source |
| Network | `requestUrl` has no CORS restrictions and returns `arrayBuffer`; `fetch` works for CORS-enabled hosts and allows streaming progress. | `obsidian.d.ts` |
| APIs used | All present in Obsidian 1.0.0 (`@since 0.9.x` in the typings; `Platform` since 1.0). `FileManager.createNewMarkdownFile` is **not** in the 1.16 typings — `Vault.create` is used instead. | `node_modules/obsidian/obsidian.d.ts` 1.16.0 |
| Mobile debugging | Android: Chrome remote debugging; iOS 16.4+: Safari Web Inspector. Emulation on desktop: `this.app.emulateMobile(true)`. | Obsidian mobile development docs |

## 5. Reference plugin: Speech Kit for Obsidian

Studied for UX and structure (commands, preview-then-insert, settings layering, third-party notices). Its architecture is a **native sidecar** (`native/`, Rust toolchain, `sidecar-version.json`) — desktop-only by construction — so it is not a model for a cross-platform runtime. No code was copied.

## 6. Gaps and open questions

- **Real-device verification is outstanding** for every platform (see `docs/PLATFORM_SUPPORT.md`). Nothing in this repository claims a platform as tested.
- Streaming RTF near 0.5 on a slow shared CPU means a slow phone could fall below real time for live dictation; the controller bounds its queue and reports dropped pieces.
- Per-pack accuracy (e.g. is `en-fa`'s English as good as `en-ru-uk`'s?) is not benchmarked here; the default is the smallest pack that has the language and the user can choose another.
- `uz-Latin-Russian` semantics are inferred from its name; the display name carries that wording.

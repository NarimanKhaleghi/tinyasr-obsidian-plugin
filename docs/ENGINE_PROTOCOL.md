# Engine protocol

The contract between the plugin (main thread) and the engine host — a dedicated Web Worker when the host allows
one, or the same code inline. Source: `src/worker/protocol.ts`, `engine-dispatcher.ts`, `engine-worker.ts`.

Rules: every request carries an integer `id`; the host answers exactly once with the same `id`, in order. The
engine is sequential by design (one session, one file job), and requests are serialised by the host. `ArrayBuffer`
fields are **transferred** to the worker (the sender's copy is detached).

## Requests (main thread → host)

| type | fields | response | notes |
|---|---|---|---|
| `INIT` | `wasmRelaxedB64`, `wasmPlainB64`, `mode` | `READY {abiVersion, simd, mode}` | tries relaxed SIMD, then SIMD128; ABI must be 10 |
| `SET_VAD` | `vad: ArrayBuffer` | `OK` | Silero VAD, required before any pack |
| `SET_PARA` | `para: ArrayBuffer \| null` | `OK` | tinypar; applies to packs loaded afterwards |
| `LOAD_MODEL` | `modelId`, `asr: ArrayBuffer` | `MODEL_LOADED {modelId, languages, chunkMs, loadMs}` | the engine validates the file |
| `UNLOAD_MODEL` | `modelId` | `OK` | |
| `LOAD_LID` | `lid: ArrayBuffer` | `LID_LOADED {languages}` | tinylid |
| `LID_DETECT` | `samples: ArrayBuffer`, `candidates: string[]` | `LID_RESULT {language \| null, p}` | `null` = no speech; `p` is the probability among the candidates |
| `SESSION_START` | `modelId`, `languageCode`, `beam` | `SESSION_STARTED {language}` | exactly one language; fails otherwise |
| `SESSION_PUSH` | `samples: ArrayBuffer` (16 kHz mono) | `EVENTS {events}` | partial / commit / eou |
| `SESSION_FINISH` | — | `EVENTS {events}` | last commit, tinypar `replace`, final `eou` |
| `SESSION_SET_CONTEXT` | `title`, `description`, `caption`, `score` | `OK` | context bias from raw text |
| `SESSION_CANCEL` | — | `OK` | drops the session without finishing |
| `FILE_START` | `modelId`, `languageCode`, `beam` | `OK` | |
| `FILE_PUSH` | `samples: ArrayBuffer` | `FILE_PIECES {pieces, position}` | pushes in ≤ 5 s pieces internally |
| `FILE_FINISH` | — | `FILE_PIECES {pieces, position: -1}` | |
| `FILE_CANCEL` | — | `OK` | |
| `DISPOSE` | — | `DISPOSED` | frees everything |

Every request may instead answer `ERROR {code, message}`; the host turns that into a rejected promise
(`EngineHostError`). Codes: `WASM_UNSUPPORTED`, `MODEL_LOAD_FAILED`, `MODEL_NOT_LOADED`,
`LANGUAGE_NOT_SUPPORTED`, `SESSION_FAILED`, `FILE_FAILED`, `LID_FAILED`, `BUSY`, `DISPOSED`, `INTERNAL`.

## Event shapes (from `include/tinyasr.h`, ABI 10)

```json
{"type":"commit","words":[{"text":"Hello,","start":0.52,"end":0.9}]}
{"type":"replace","words":[...]}
{"type":"partial","open":[...],"tail":[...]}
{"type":"eou","at":3.1,"p":0.93}
```

File pieces: `{"text","start","end","join"}`; with tinypar, `"\n"` / `"\n\n"` words with `join: true`.

## Backpressure

The controller keeps at most 50 chunks (2 s) waiting for the engine; beyond that the oldest audio is dropped and
counted, and the review window reports it. File jobs push 5 s blocks one at a time, awaiting each answer.

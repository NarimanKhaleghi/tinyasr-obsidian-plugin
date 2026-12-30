# ADR 0006 — Automatic language detection and fallback

**Status:** accepted · **Date:** 2026-12-30

## Decision
Live: buffer the first seconds of 16 kHz audio, run `tinylid_detect` with the codes of the **installed** packs (preferred spelling first), map the answer with `mapLidToAsr`, start the session with that one code and replay the buffer. Retry every 3 s up to 20 s while there is no speech. Files: detect on the first 30 s.

Fallback rules: if no candidate reaches the user's confidence threshold (default 0.6), or the detected language has no installed pack, the **fallback language** is used and a notice says which language was detected and why it was not used. If no pack is installed at all, the fallback language's pack is downloaded. A language tinylid knows but no pack transcribes (`ca`, `ne`, `sw`, `tl`) is never mapped to an unrelated language.

## Consequences
- The identifier's 79 classes and the recogniser's 94 codes are kept apart in the catalog; `no`/`uz`/`zh` map to the user's preferred variant (`no-Bokmål`, `uz-Latn`, `zh-Hans` by default).
- Automatic mode downloads tinylid (3.9 MiB) on first use.

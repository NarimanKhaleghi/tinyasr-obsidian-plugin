# ADR 0008 — Licences and third-party assets

**Status:** accepted · **Date:** 2026-12-30

## Findings
- TinyASR library and model files: **Apache-2.0** at the pinned commit (changed from GPL-3.0 on 2026-12-29). The Apache text is kept at `licenses/TinyASR-LICENSE`.
- Training data: YODAS v3 (CC BY 3.0, ESPnet) — an attribution note, not a licence of the weights.
- Silero VAD: MIT. tinylid and tinypar are part of TinyASR (Apache-2.0).
- The wasm builds are unmodified upstream artefacts of the pinned commit; their SHA-256 is in `pins.json` and `THIRD_PARTY_NOTICES.md`.

## Decision
Embed and redistribute the two wasm builds under Apache-2.0 with the notice file; **download** model files from upstream at runtime (not redistributed in our releases). Re-check the licence at the exact commit before every release; if a licence or distribution right is unclear, do not ship the asset. The plugin's own licence is the owner's decision (see RELEASE.md); `MIT` is the placeholder in `package.json`.

## Consequences
- Every release records the engine commit, ABI, catalog version and asset checksums.
- No upstream logos or names are used in a way that suggests endorsement.

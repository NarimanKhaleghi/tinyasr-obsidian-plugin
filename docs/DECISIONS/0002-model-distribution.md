# ADR 0002 — Model distribution

**Status:** accepted · **Date:** 2026-12-30

## Context
38 packs (28.7–37.9 MiB gzipped) plus VAD, tinylid and tinypar. Only what the user needs may be downloaded; downloads must be verifiable and must not depend on a moving branch.

## Options
1. Re-host every pack in this repository's releases (≈ 1.3 GB per release).
2. Download from the **pinned upstream commit** on `raw.githubusercontent.com`, verify SHA-256, cache locally.
3. Hugging Face snapshot.

## Decision
**Option 2.** `src/data/model-catalog.json` (generated from the engine's own API) records each asset's path, size and SHA-256 at commit `c2e03f2…`. `ModelManager` downloads `${base}/${asset}` with streaming progress (fallback: `requestUrl`), verifies size and SHA-256, gunzips and stores the decompressed bytes in IndexedDB. `base` is the pinned URL unless the user sets a mirror in Settings → Advanced — a mirror cannot inject anything because the checksum is still enforced.

## Consequences
- Availability depends on GitHub being reachable; the mirror setting exists for networks where it is not.
- Model files are never in git history and never in the vault's note folders.
- Upstream deleting or rewriting the commit would break first downloads for this plugin version; a plugin update with a new pin (and fresh checksums) is the remedy.

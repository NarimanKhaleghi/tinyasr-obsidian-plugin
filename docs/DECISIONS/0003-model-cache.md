# ADR 0003 — Model cache storage

**Status:** accepted · **Date:** 2026-12-30

## Context
Downloaded models must be reused offline. Storing 30–40 MB files in the vault would bloat sync; WebView storage may be evicted.

## Decision
**IndexedDB** (`tinyasr-dictation` / `assets`), holding the **decompressed** bytes so loading needs no gunzip. Each record stores the download's SHA-256 (catalog value) and a SHA-256 of the stored bytes; a record that fails the check is deleted and downloaded again. An `AssetStore` interface keeps the door open for a vault-config-dir adapter if a host turns out to evict IndexedDB.

## Consequences
- A WebView that evicts storage costs the user a re-download, nothing else. The diagnostics and the model manager show what is installed.
- Not stored: audio, transcripts, note names, anything personal.

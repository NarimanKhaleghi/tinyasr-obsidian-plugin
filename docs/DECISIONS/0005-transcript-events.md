# ADR 0005 — TinyASR event semantics

**Status:** accepted · **Date:** 2026-12-30

## Decision
`TranscriptReducer` implements ABI 10 exactly: `commit` appends final words; `replace` (tinypar at finish) **replaces every committed word**; each `partial` replaces the previous partial and is shown after the committed text; `eou` changes nothing. Words are joined with a space unless `join` is set; `"\n"`/`"\n\n"` join-words from tinypar break lines and paragraphs. File pieces are words and use the same joiner.

## Consequences
- Never append all event text: a second pass must be able to rewrite the whole transcript.
- Unit tests cover duplication, replacement, partial replacement and line breaks; the integration test checks the final text of the real engine.

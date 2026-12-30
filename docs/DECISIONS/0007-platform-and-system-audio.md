# ADR 0007 — Platform matrix and system audio

**Status:** accepted · **Date:** 2026-12-30

## Decision
One TypeScript code base, `isDesktopOnly: false`, no Node/Electron at runtime. Every host capability is probed at runtime (`detectCapabilities`) and the UI only offers what the probe confirmed.

System audio is **experimental and best effort**: desktop only (hidden on mobile), started by a direct user action, `getDisplayMedia({video:true, audio:true})`, then a check for a **real audio track**; if none was shared, every track is released immediately and the message points to the microphone and file paths.

## Consequences
- See `PLATFORM_SUPPORT.md` for the honest status per platform: nothing is marked tested until it has been tested inside Obsidian on that platform.
- A native companion/bridge for reliable system audio would be a separate project.

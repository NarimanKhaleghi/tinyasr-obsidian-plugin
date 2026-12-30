# Security

## Reporting a vulnerability

Please do not open a public issue for a security problem. Use GitHub's private vulnerability reporting on this repository (“Security” → “Report a vulnerability”), or contact the maintainer through the profile listed in `manifest.json`.

## What this plugin trusts

- **Model files** are downloaded only from the pinned upstream commit (or a mirror the user configures) and are rejected unless their size and SHA-256 match the catalog compiled into the plugin; the engine validates the file format again on load.
- **The WebAssembly runtime** is embedded at build time after the same SHA-256 check; the plugin never fetches or evaluates code at run time.
- **Recognised text is untrusted input**: it is rendered with `setText` / `textarea.value`, never as HTML (enforced by ESLint), and inserted into notes only on the user's explicit action.
- **Permissions**: the microphone is requested only when the user starts dictation; all tracks, audio contexts and workers are released on stop, cancel, error and unload.
- **No telemetry** and no network use other than the model downloads described in `docs/PRIVACY.md`.

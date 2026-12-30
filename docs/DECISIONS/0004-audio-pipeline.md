# ADR 0004 — Resampling and the audio pipeline

**Status:** accepted · **Date:** 2026-12-30

## Decision
Follow the upstream demo's algorithm, which is known to work with this model: when downsampling by 2× or more, a 3-tap moving average (anti-aliasing) then linear interpolation at fractional positions; plain linear interpolation when upsampling. One streaming implementation (`LinearResampler`) with a three-sample carry across blocks serves microphone, system audio and files; a unit test proves block-wise feeding equals whole-file resampling.

The `AudioContext` runs at the **device's** rate (forcing 16 kHz yields silence on some setups, per upstream). Capture uses an AudioWorklet that only accumulates and posts raw device-rate blocks; a ScriptProcessorNode is the fallback. Resampling happens on the main thread (cheap), inference in the engine host.

## Consequences
- 8 kHz test audio is upsampled (no information added); accuracy on it is a lower bound, not a claim about 16 kHz recordings.
- NaN/Infinity samples become 0, out-of-range samples are clamped, N channels are averaged before resampling.

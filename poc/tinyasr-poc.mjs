// Proof of Concept: run the REAL TinyASR WebAssembly build (upstream commit c2e03f2, single-thread,
// env.now-only import) against a REAL model pack and a REAL PCM file, in Node, with zero npm dependencies.
//
// Usage:
//   node poc/tinyasr-poc.mjs <wasm> <model.tzf.gz> <silero_vad.onnx.gz> <audio.wav> [lang] [tinylid.bin.gz]
//
// Every ABI call below is taken verbatim from include/tinyasr.h / include/tinylid.h at the pinned commit and
// mirrors web/index.html (the official demo). This file is the executable evidence for Stage 0 of the spec.

import { readFileSync } from "node:fs";

const [wasmPath, modelPath, vadPath, audioPath, langArg = "en", lidPath] = process.argv.slice(2);
if (!wasmPath || !modelPath || !vadPath || !audioPath) {
  console.error("usage: node poc/tinyasr-poc.mjs <wasm> <model.tzf.gz> <vad.onnx.gz> <audio.wav> [lang] [tinylid.bin.gz]");
  process.exit(2);
}

const t0 = performance.now();
const ms = () => `${(performance.now() - t0).toFixed(0).padStart(6)} ms`;

// ---------------------------------------------------------------- gunzip (same API the browser has)
async function gunzip(buf) {
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

// ---------------------------------------------------------------- minimal WAV/PCM reader (16-bit int PCM)
function readWavPcm(buf) {
  const v = new DataView(buf);
  if (v.getUint32(0, true) !== 0x46464952 || v.getUint32(8, true) !== 0x45564157) throw new Error("not a RIFF/WAVE file");
  let fmt = null, data = null;
  for (let off = 12; off + 8 <= buf.byteLength; ) {
    const id = v.getUint32(off, true), size = v.getUint32(off + 4, true), body = off + 8;
    if (id === 0x20746d66) fmt = { format: v.getUint16(body, true), channels: v.getUint16(body + 2, true), sampleRate: v.getUint32(body + 4, true), bits: v.getUint16(body + 14, true) };
    else if (id === 0x61746164) data = new Uint8Array(buf, body, Math.min(size, buf.byteLength - body));
    off = body + size + (size & 1);
  }
  if (!fmt || !data) throw new Error("WAV has no fmt/data chunk");
  if (fmt.format !== 1 || fmt.bits !== 16) throw new Error(`unsupported WAV: format=${fmt.format} bits=${fmt.bits}`);
  const n = Math.floor(data.byteLength / 2);
  const out = new Float32Array(n);
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (let i = 0; i < n; i++) out[i] = dv.getInt16(i * 2, true) / 32768;
  return { samples: out, sampleRate: fmt.sampleRate, channels: fmt.channels };
}

// linear-interpolation resampler (PoC grade; production uses the tested pipeline)
function resampleLinear(input, fromRate, toRate) {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate, outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const t = i * ratio, k = Math.floor(t), f = t - k;
    const a = input[Math.min(k, input.length - 1)], b = input[Math.min(k + 1, input.length - 1)];
    out[i] = a + (b - a) * f;
  }
  return out;
}

// ---------------------------------------------------------------- WASM instantiation (identical to demo)
const now = () => performance.now() / 1000;
const wasmBytes = readFileSync(wasmPath);
console.log(`[${ms()}] wasm bytes: ${wasmBytes.byteLength}, WebAssembly.validate = ${WebAssembly.validate(wasmBytes)}`);
const { instance: { exports: x } } = await WebAssembly.instantiate(wasmBytes, { env: { now } });
const mem = () => new Uint8Array(x.memory.buffer);
console.log(`[${ms()}] instantiated. tinyasr_version() = ${x.tinyasr_version()}`);
console.log(`[${ms()}] exported: ${Object.keys(x).filter(k => /^(tinyasr|tinylid)_/.test(k)).sort().join(", ")}`);

const str = p => { if (!p) return null; const m = mem(); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)); };
const put = b => { const p = x.tinyasr_alloc(b.length); mem().set(b, p); return [p, b.length]; };
const free = ([p, n]) => x.tinyasr_dealloc(p, n);
const cstr = s => put(new TextEncoder().encode(s + "\0"));
const withPcm = (a, f) => {
  const p = x.tinyasr_alloc(a.length * 4);
  new Float32Array(x.memory.buffer, p, a.length).set(a);
  try { return f(p); } finally { x.tinyasr_dealloc(p, a.length * 4); }
};

// ---------------------------------------------------------------- load model pack + VAD
const [asrBuf, vadBuf] = await Promise.all([gunzip(readFileSync(modelPath)), gunzip(readFileSync(vadPath))]);
console.log(`[${ms()}] gunzipped model ${(asrBuf.byteLength / 1048576).toFixed(1)} MiB, VAD ${(vadBuf.byteLength / 1048576).toFixed(2)} MiB`);

const a = put(new Uint8Array(asrBuf)), v = put(new Uint8Array(vadBuf)), err = x.tinyasr_alloc(256);
const tLoad = performance.now();
const M = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 256);
free(a); free(v);
const loadErr = str(err); x.tinyasr_dealloc(err, 256);
if (!M) throw new Error(`tinyasr_load failed: ${loadErr}`);
console.log(`[${ms()}] tinyasr_load OK in ${(performance.now() - tLoad).toFixed(0)} ms; chunk_ms = ${x.tinyasr_chunk_ms(M)}`);

const langCount = x.tinyasr_lang_count(M);
const langs = [];
for (let i = 0; i < langCount; i++) langs.push(str(x.tinyasr_lang(M, i)));
console.log(`[${ms()}] pack languages (${langCount}): ${langs.join(", ")}`);

// ---------------------------------------------------------------- audio -> 16 kHz mono float32
const pcmIn = readWavPcm(readFileSync(audioPath).buffer);
const pcm = resampleLinear(pcmIn.samples, pcmIn.sampleRate, 16000);
const seconds = pcm.length / 16000;
console.log(`[${ms()}] audio: ${pcmIn.sampleRate} Hz, ${pcmIn.channels} ch, ${(pcmIn.samples.length / pcmIn.sampleRate).toFixed(2)} s -> 16 kHz mono, ${pcm.length} samples (${seconds.toFixed(2)} s)`);

// ---------------------------------------------------------------- streaming session
const lang = langArg;
if (!langs.some(l => l.toLowerCase() === lang.toLowerCase())) throw new Error(`lang "${lang}" not in pack: ${langs.join(", ")}`);
const BEAM = 1;
const l = cstr(lang), serr = x.tinyasr_alloc(512);
mem()[serr] = 0;
const S = x.tinyasr_session_new(M, l[0], x.tinyasr_clock(), BEAM, 0, serr, 512);
const sErr = str(serr); free(l); x.tinyasr_dealloc(serr, 512);
if (!S) throw new Error(`tinyasr_session_new failed: ${sErr}`);
console.log(`[${ms()}] session started, lang = ${str(x.tinyasr_session_lang(S))}`);

const CHUNK = 16000 * 0.5; // 0.5 s chunks for the PoC
const tInf = performance.now();
const counts = {};
let partials = 0;
const drain = json => { for (const e of JSON.parse(json)) { counts[e.type] = (counts[e.type] || 0) + 1; if (e.type === "partial") partials++; } };
for (let off = 0; off < pcm.length; off += CHUNK) {
  const ch = pcm.subarray(off, Math.min(off + CHUNK, pcm.length));
  drain(str(withPcm(ch, p => x.tinyasr_session_push(S, p, ch.length))));
}
drain(str(x.tinyasr_session_finish(S)));
x.tinyasr_session_free(S);
const infMs = performance.now() - tInf;
console.log(`[${ms()}] STREAM events: ${JSON.stringify(counts)}  |  inference ${infMs.toFixed(0)} ms  RTF=${(infMs / 1000 / seconds).toFixed(3)}  (${(seconds / (infMs / 1000)).toFixed(1)}x realtime)`);

// ---------------------------------------------------------------- file/batch API
const tFile = performance.now();
const fl = cstr(lang), ferr = x.tinyasr_alloc(512);
mem()[ferr] = 0;
const F = x.tinyasr_file_new(M, fl[0], BEAM, ferr, 512);
const fErr = str(ferr); free(fl); x.tinyasr_dealloc(ferr, 512);
if (!F) throw new Error(`tinyasr_file_new failed: ${fErr}`);
const pieces = [];
const drainFile = () => { for (let r; (r = x.tinyasr_file_next(F));) pieces.push(...JSON.parse(str(r))); };
for (let off = 0; off < pcm.length; off += 80000) {
  const ch = pcm.subarray(off, Math.min(off + 80000, pcm.length));
  withPcm(ch, p => x.tinyasr_file_push(F, p, ch.length));
  drainFile();
}
x.tinyasr_file_finish(F);
drainFile();
const fileMs = performance.now() - tFile;
x.tinyasr_file_free(F);
console.log(`[${ms()}] FILE API: ${pieces.length} words, lang=${lang}, inference ${fileMs.toFixed(0)} ms, RTF=${(fileMs / 1000 / seconds).toFixed(3)}`);
console.log(`[${ms()}] FILE TEXT: ${pieces.map(w => w.text).join(" ")}`);

// ---------------------------------------------------------------- tinylid (optional)
if (lidPath) {
  const lidBuf = await gunzip(readFileSync(lidPath));
  const lb = new Uint8Array(lidBuf), lp = x.tinylid_alloc(lb.length);
  mem().set(lb, lp);
  const H = x.tinylid_load(lp, lb.length);
  x.tinylid_dealloc(lp, lb.length);
  if (!H) throw new Error("tinylid_load failed");
  const n = x.tinylid_num_languages(H);
  const lidLangs = [];
  for (let i = 0; i < n; i++) lidLangs.push(str(x.tinylid_language(H, i)));
  console.log(`[${ms()}] tinylid: ${n} languages: ${lidLangs.join(",")}`);
  const tLid = performance.now();
  const ap = x.tinylid_alloc(pcm.length * 4), op = x.tinylid_alloc(n * 4);
  new Float32Array(x.memory.buffer, ap, pcm.length).set(pcm);
  const rc = x.tinylid_predict(H, ap, pcm.length, 16000, 0, op);
  const probs = Array.from(new Float32Array(x.memory.buffer, op, n));
  x.tinylid_dealloc(ap, pcm.length * 4); x.tinylid_dealloc(op, n * 4);
  const top = probs.map((p, i) => ({ lang: lidLangs[i], p })).sort((q, r) => r.p - q.p).slice(0, 5);
  console.log(`[${ms()}] tinylid_predict rc=${rc} in ${(performance.now() - tLid).toFixed(0)} ms; top5: ${top.map(t => `${t.lang}=${t.p.toFixed(3)}`).join("  ")}`);
  // tinylid_detect: pick ONE of the candidate codes the ASR packs actually offer (the way to choose a language for tinyasr)
  const ap2 = x.tinylid_alloc(pcm.length * 4);
  new Float32Array(x.memory.buffer, ap2, pcm.length).set(pcm);
  const lo = x.tinylid_alloc(32), po = x.tinylid_alloc(4);
  const cand2 = cstr("en,ru,uk,fa,ar,zh,es,de,fr");
  const tDet = performance.now();
  const drc2 = x.tinylid_detect(H, ap2, pcm.length, cand2[0], lo, 32, po);
  const detected = str(lo), pDet = new Float32Array(x.memory.buffer, po, 1)[0];
  free(cand2); x.tinylid_dealloc(ap2, pcm.length * 4); x.tinylid_dealloc(lo, 32); x.tinylid_dealloc(po, 4);
  console.log(`[${ms()}] tinylid_detect(candidates) rc=${drc2} -> "${detected}" p=${pDet.toFixed(3)} in ${(performance.now() - tDet).toFixed(0)} ms`);
  x.tinylid_free(H);
}

// ---------------------------------------------------------------- negative test: a language the pack lacks must be rejected (FR-ASR-004)
{
  const bad = cstr("fa"), berr = x.tinyasr_alloc(512);
  mem()[berr] = 0;
  const B = x.tinyasr_session_new(M, bad[0], x.tinyasr_clock(), BEAM, 0, berr, 512);
  const bErr = str(berr); free(bad); x.tinyasr_dealloc(berr, 512);
  console.log(`[${ms()}] NEGATIVE session_new(lang="fa" on en-ru-uk pack) -> ${B ? "UNEXPECTED SUCCESS" : "NULL (correct)"} reason="${bErr}"`);
  const list = cstr("en,ru"), lerr = x.tinyasr_alloc(512);
  mem()[lerr] = 0;
  const L = x.tinyasr_session_new(M, list[0], x.tinyasr_clock(), BEAM, 0, lerr, 512);
  const lErr = str(lerr); free(list); x.tinyasr_dealloc(lerr, 512);
  console.log(`[${ms()}] NEGATIVE session_new(lang="en,ru" list) -> ${L ? "UNEXPECTED SUCCESS" : "NULL (correct)"} reason="${lErr}"`);
}

x.tinyasr_free(M);
console.log(`[${ms()}] DONE. rss=${(process.memoryUsage.rss() / 1048576).toFixed(0)} MiB`);

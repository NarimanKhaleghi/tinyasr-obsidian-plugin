// Generates src/data/model-catalog.json from the model files' OWN API (tinyasr_lang_count / tinyasr_lang and
// tinylid_language) at the pinned upstream commit, never from a hand-written list.
//
//   node scripts/generate-model-catalog.mjs [--upstream <path-to-pinned-clone>] [--out <file>]
//
// The upstream clone must be checked out at EXACTLY the commit recorded in src/data/pins.json; the script refuses
// otherwise. Every asset gets its real SHA-256 and byte size here; CI re-verifies them with verify-assets.mjs.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : dflt; };
const root = resolve(import.meta.dirname, "..");
const pins = JSON.parse(readFileSync(join(root, "src/data/pins.json"), "utf8"));
const upstream = resolve(arg("--upstream", join(root, ".upstream-cache/tinyasr")));
const out = resolve(arg("--out", join(root, "src/data/model-catalog.json")));

// ---- guard: the clone must be the pinned commit
const head = execFileSync("git", ["-C", upstream, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
if (head !== pins.tinyAsrCommit) {
  console.error(`refusing: upstream HEAD ${head} != pinned ${pins.tinyAsrCommit}`);
  process.exit(1);
}
const sha256 = buf => createHash("sha256").update(buf).digest("hex");
async function gunzip(buf) {
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

// ---- instantiate the pinned single-thread runtime (same import object the plugin uses)
const wasm = readFileSync(join(upstream, "web/tinyasr.wasm"));
if (sha256(wasm) !== pins.assets["web/tinyasr.wasm"].sha256) { console.error("refusing: tinyasr.wasm hash mismatch"); process.exit(1); }
const { instance: { exports: x } } = await WebAssembly.instantiate(wasm, { env: { now: () => performance.now() / 1000 } });
if (x.tinyasr_version() !== pins.engineAbiVersion) { console.error(`refusing: ABI ${x.tinyasr_version()} != ${pins.engineAbiVersion}`); process.exit(1); }
const mem = () => new Uint8Array(x.memory.buffer);
const str = p => { if (!p) return null; const m = mem(); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)); };
const put = b => { const p = x.tinyasr_alloc(b.length); mem().set(b, p); return [p, b.length]; };
const free = ([p, n]) => x.tinyasr_dealloc(p, n);

const vadGz = readFileSync(join(upstream, "models/silero_vad.onnx.gz"));
const vad = new Uint8Array(await gunzip(vadGz));

// ---- every *.tzf.gz: load it, ask the engine which languages it has
const models = [];
const files = readdirSync(join(upstream, "models")).filter(f => f.endsWith(".tzf.gz")).sort();
for (const file of files) {
  const rel = `models/${file}`;
  const gz = readFileSync(join(upstream, rel));
  const t = performance.now();
  const a = put(new Uint8Array(await gunzip(gz))), v = put(vad), err = x.tinyasr_alloc(256);
  const m = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 256);
  const e = str(err);
  free(a); free(v); x.tinyasr_dealloc(err, 256);
  if (!m) { console.error(`${rel}: load failed: ${e}`); process.exit(1); }
  const n = x.tinyasr_lang_count(m);
  const languages = [];
  for (let i = 0; i < n; i++) languages.push({ code: str(x.tinyasr_lang(m, i)) });
  const chunkMs = x.tinyasr_chunk_ms(m);
  x.tinyasr_free(m);
  models.push({ modelId: file.replace(/\.tzf\.gz$/, ""), asset: rel, sha256: sha256(gz), compressedBytes: gz.byteLength, chunkMs, languages });
  console.log(`${rel.padEnd(34)} ${(gz.byteLength / 1048576).toFixed(1).padStart(6)} MiB  sha256=${sha256(gz).slice(0, 12)}…  ${languages.length} lang: ${languages.map(l => l.code).join(",")}  (load ${(performance.now() - t).toFixed(0)} ms)`);
}

// ---- tinylid: its own class list, recorded separately (it is NOT the ASR language list)
const lidGz = readFileSync(join(upstream, "models/tinylid.bin.gz"));
const lb = new Uint8Array(await gunzip(lidGz)), lp = x.tinylid_alloc(lb.length);
mem().set(lb, lp);
const H = x.tinylid_load(lp, lb.length);
x.tinylid_dealloc(lp, lb.length);
if (!H) { console.error("tinylid_load failed"); process.exit(1); }
const lidLangs = [];
for (let i = 0, n = x.tinylid_num_languages(H); i < n; i++) lidLangs.push(str(x.tinylid_language(H, i)));
x.tinylid_free(H);

// ---- the auxiliary assets
const aux = {};
for (const rel of ["models/silero_vad.onnx.gz", "models/tinylid.bin.gz", "models/tinypar.tpar.gz", "web/tinyasr.wasm", "web/tinyasr-relaxed.wasm"]) {
  const b = readFileSync(join(upstream, rel));
  aux[rel] = { sha256: sha256(b), bytes: b.byteLength };
}

const asrCodes = [...new Set(models.flatMap(m => m.languages.map(l => l.code)))].sort();
const lidOnly = lidLangs.filter(c => !asrCodes.includes(c));
const catalog = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString().slice(0, 10),
  generator: "scripts/generate-model-catalog.mjs",
  tinyAsrCommit: pins.tinyAsrCommit,
  modelSnapshot: pins.tinyAsrCommit, // the model files live in the same repo at the same commit
  engineAbiVersion: pins.engineAbiVersion,
  upstreamBaseUrl: `${pins.upstreamRawBase}/${pins.tinyAsrCommit}/`,
  models,
  auxiliary: {
    vad: { id: "silero-vad", asset: "models/silero_vad.onnx.gz", ...aux["models/silero_vad.onnx.gz"] },
    lid: { id: "tinylid", asset: "models/tinylid.bin.gz", ...aux["models/tinylid.bin.gz"], languages: lidLangs },
    para: { id: "tinypar", asset: "models/tinypar.tpar.gz", ...aux["models/tinypar.tpar.gz"] },
  },
  runtime: {
    wasm: { asset: "web/tinyasr.wasm", ...aux["web/tinyasr.wasm"] },
    wasmRelaxed: { asset: "web/tinyasr-relaxed.wasm", ...aux["web/tinyasr-relaxed.wasm"] },
  },
  stats: { modelCount: models.length, asrLanguageCount: asrCodes.length, lidLanguageCount: lidLangs.length, lidOnlyCodes: lidOnly },
};
writeFileSync(out, JSON.stringify(catalog, null, "\t") + "\n");
console.log(`\nwrote ${out}`);
console.log(`models=${models.length}  ASR languages=${asrCodes.length}  tinylid classes=${lidLangs.length}  tinylid-only=${lidOnly.length} (${lidOnly.join(",")})`);

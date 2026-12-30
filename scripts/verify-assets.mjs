// Verifies every checksum in src/data/model-catalog.json against the real upstream files at the pinned commit
// (CI and release gate; spec FR-ASR-007, §11.2). Uses a local checkout with --upstream when given, else downloads
// each file from the pinned raw URL into .upstream-cache (38 packs ≈ 1.3 GB; CI passes the checkout instead).
//
//   node scripts/verify-assets.mjs [--upstream <pinned-clone>] [--sample N]
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const root = resolve(import.meta.dirname, "..");
const catalog = JSON.parse(readFileSync(join(root, "src/data/model-catalog.json"), "utf8"));
const pins = JSON.parse(readFileSync(join(root, "src/data/pins.json"), "utf8"));
const upstream = arg("--upstream", null);
const sample = Number(arg("--sample", "0"));
const cache = join(root, ".upstream-cache/assets");
mkdirSync(cache, { recursive: true });
const sha256 = b => createHash("sha256").update(b).digest("hex");

if (catalog.tinyAsrCommit !== pins.tinyAsrCommit) fail(`catalog commit ${catalog.tinyAsrCommit} != pins ${pins.tinyAsrCommit}`);
if (upstream) {
	const head = execFileSync("git", ["-C", upstream, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
	if (head !== pins.tinyAsrCommit) fail(`upstream HEAD ${head} != pinned ${pins.tinyAsrCommit}`);
}

const entries = [
	...catalog.models.map(m => ({ asset: m.asset, sha256: m.sha256, bytes: m.compressedBytes })),
	catalog.auxiliary.vad, catalog.auxiliary.lid, catalog.auxiliary.para,
].map(e => ({ asset: e.asset, sha256: e.sha256, bytes: e.bytes }));

let checked = 0, failures = 0;
for (const [i, e] of entries.entries()) {
	if (sample > 0 && i >= sample && e.asset !== "models/silero_vad.onnx.gz") continue;
	const actual = await bytes(e.asset);
	const hash = sha256(actual);
	const ok = hash === e.sha256 && (e.bytes === undefined || actual.byteLength === e.bytes);
	checked++;
	if (!ok) { failures++; console.error(`MISMATCH ${e.asset}: catalog ${e.sha256.slice(0, 12)}…/${e.bytes} actual ${hash.slice(0, 12)}…/${actual.byteLength}`); }
	else console.log(`ok ${e.asset}`);
}
// the embedded runtime files
for (const [rel, pinned] of Object.entries(pins.assets)) {
	const actual = await bytes(rel);
	const hash = sha256(actual);
	checked++;
	if (hash !== pinned.sha256 || actual.byteLength !== pinned.bytes) { failures++; console.error(`MISMATCH ${rel}`); }
	else console.log(`ok ${rel}`);
}
if (failures) fail(`${failures} of ${checked} assets failed verification`);
console.log(`verified ${checked} assets at ${pins.tinyAsrCommit}`);

async function bytes(rel) {
	if (upstream) return readFileSync(join(upstream, rel));
	const cached = join(cache, rel.replace(/\//g, "__"));
	if (existsSync(cached)) return readFileSync(cached);
	const url = `${pins.upstreamRawBase}/${pins.tinyAsrCommit}/${rel}`;
	const res = await fetch(url);
	if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
	const b = new Uint8Array(await res.arrayBuffer());
	writeFileSync(cached, b);
	return b;
}
function fail(msg) { console.error(msg); process.exit(1); }

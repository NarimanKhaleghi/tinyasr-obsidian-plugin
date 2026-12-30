// Browser end-to-end harness (Chromium via Playwright): does the engine Worker bundle start from a Blob URL,
// shake hands, and transcribe the real fixture through the real protocol with transferred ArrayBuffers?
// This is the same Worker path the plugin uses in Obsidian desktop (Electron/Chromium) and Android (Chromium
// WebView). It is NOT a test inside Obsidian — that remains a manual step on real installs (docs/TESTING.md).
//
//   TINYASR_UPSTREAM=/path/to/pinned/clone node tests/e2e/browser-worker-harness.mjs
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { ensureFixture } from "../../scripts/fetch-fixture.mjs";

const root = new URL("../../", import.meta.url).pathname;
const upstream = process.env.TINYASR_UPSTREAM;
if (!upstream || !existsSync(join(upstream, "web/tinyasr.wasm"))) {
	console.error("set TINYASR_UPSTREAM to the pinned TinyASR checkout");
	process.exit(2);
}
if (!existsSync(join(root, "src/generated/worker-source.ts"))) {
	console.error("run `node scripts/build-worker.mjs` first");
	process.exit(2);
}
const workerSource = JSON.parse(readFileSync(join(root, "src/generated/worker-source.ts"), "utf8").match(/ENGINE_WORKER_SOURCE = (".*");/)[1]);
const files = {
	"/": { body: "<!doctype html><title>tinyasr harness</title>", type: "text/html" },
	"/worker.js": { body: workerSource, type: "text/javascript" },
	"/page.js": { body: readFileSync(new URL("./worker-page.js", import.meta.url), "utf8"), type: "text/javascript" },
	"/tinyasr-relaxed.wasm": { body: readFileSync(join(upstream, "web/tinyasr-relaxed.wasm")), type: "application/wasm" },
	"/tinyasr.wasm": { body: readFileSync(join(upstream, "web/tinyasr.wasm")), type: "application/wasm" },
	"/model.tzf.gz": { body: readFileSync(join(upstream, "models/en-ru-uk.tzf.gz")), type: "application/gzip" },
	"/vad.onnx.gz": { body: readFileSync(join(upstream, "models/silero_vad.onnx.gz")), type: "application/gzip" },
	"/audio.wav": { body: readFileSync(await ensureFixture()), type: "audio/wav" },
};
const server = createServer((req, res) => {
	const f = files[req.url];
	if (!f) { res.writeHead(404).end(); return; }
	res.writeHead(200, { "content-type": f.type, "content-length": f.body.length });
	res.end(f.body);
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
const page = await browser.newPage();
page.on("console", m => console.log(`  [page] ${m.text()}`));
page.on("pageerror", e => console.log(`  [pageerror] ${e.message}`));
await page.goto(`${base}/`);
await page.addScriptTag({ url: `${base}/page.js` }); // defines window.runHarness
const result = await page.evaluate("runHarness(location.origin)");
await browser.close();
server.close();

console.log(JSON.stringify(result, null, 2));
const ok = result.handshake === "READY" && result.mode === "worker" && /chicken leg/i.test(result.text) && /rare dish/i.test(result.text);
console.log(ok ? "BROWSER WORKER HARNESS: PASS" : "BROWSER WORKER HARNESS: FAIL");
process.exit(ok ? 0 : 1);

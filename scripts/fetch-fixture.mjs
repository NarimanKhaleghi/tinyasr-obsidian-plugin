// Downloads the test fixture (Open Speech Repository "Harvard Sentences", free to use for testing) when it is not
// already present, and verifies its SHA-256. The file is not committed to git to keep the repository text-only.
//   node scripts/fetch-fixture.mjs
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const target = join(root, "tests/fixtures/harvard-osr_us_000_0010_8k.wav");
const SHA256 = "a4bf9becd046d7aedb6d05b6e12347a6294a44f74d263089c636fb0a2b1e6561";
const BYTES = 538014;
const URLS = [
	"https://www.voiptroubleshooter.com/open_speech/american/OSR_us_000_0010_8k.wav",
	"https://raw.githubusercontent.com/NarimanKhaleghi/tinyasr-obsidian-plugin-assets/main/OSR_us_000_0010_8k.wav",
];

export async function ensureFixture() {
	mkdirSync(join(root, "tests/fixtures"), { recursive: true });
	if (existsSync(target)) {
		const b = readFileSync(target);
		if (b.byteLength === BYTES && createHash("sha256").update(b).digest("hex") === SHA256) return target;
		console.warn("fixture present but wrong, re-downloading");
	}
	let lastError = "";
	for (const url of URLS) {
		try {
			const res = await fetch(url);
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const b = new Uint8Array(await res.arrayBuffer());
			if (b.byteLength !== BYTES) throw new Error(`size ${b.byteLength} != ${BYTES}`);
			const hash = createHash("sha256").update(b).digest("hex");
			if (hash !== SHA256) throw new Error(`sha256 ${hash.slice(0, 12)}… != pinned`);
			writeFileSync(target, b);
			return target;
		} catch (e) {
			lastError = e instanceof Error ? e.message : String(e);
		}
	}
	throw new Error(`Could not fetch the test fixture: ${lastError}. Download it manually to ${target} (see tests/fixtures/README.md).`);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === import.meta.url;
if (isMain) {
	ensureFixture()
		.then(p => console.log(`fixture ready: ${p}`))
		.catch(e => {
			console.error(e.message);
			process.exit(1);
		});
}

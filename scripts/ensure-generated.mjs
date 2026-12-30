// Creates placeholder declarations for the two git-ignored generated modules so that `tsc` (typecheck, lint CI)
// works on a fresh checkout before `npm run build` has embedded the real WebAssembly and Worker bundle.
// `npm run build`'s prebuild step overwrites both files with the real, verified content.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dir = join(root, "src/generated");
mkdirSync(dir, { recursive: true });

const stub = (name, content) => {
	const path = join(dir, name);
	if (!existsSync(path)) {
		writeFileSync(path, content);
		console.log(`created placeholder src/generated/${name} (replaced by npm run build)`);
	}
};

stub(
	"wasm-base64.ts",
	[
		"// PLACEHOLDER written by scripts/ensure-generated.mjs for typechecking before the first build.",
		"// npm run build overwrites this file with the SHA-256-verified WebAssembly.",
		'export const TINYASR_WASM_PLAIN_SHA256 = "";',
		'export const TINYASR_WASM_RELAXED_SHA256 = "";',
		'export const TINYASR_WASM_PLAIN_B64 = "";',
		'export const TINYASR_WASM_RELAXED_B64 = "";',
		"",
	].join("\n"),
);

stub(
	"worker-source.ts",
	[
		"// PLACEHOLDER written by scripts/ensure-generated.mjs for typechecking before the first build.",
		"// npm run build overwrites this file with the bundled Worker script.",
		'export const ENGINE_WORKER_SOURCE = "";',
		"",
	].join("\n"),
);

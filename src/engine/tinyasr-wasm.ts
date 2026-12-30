/**
 * Low-level binding to the TinyASR WebAssembly build (upstream commit pinned in src/data/pins.json, ABI 10).
 *
 * Every function here maps 1:1 to the C API in include/tinyasr.h and include/tinylid.h of the pinned commit:
 * the only import the module needs is `env.now` (performance.now() / 1000), which the library uses as the clock of
 * live sessions. This file has no DOM, Node or Worker dependencies so that it runs unchanged inside the plugin's
 * Worker, on the main thread (fallback), and in Node during tests.
 *
 * Memory rules (from the upstream demo, web/index.html):
 *  - bytes for the engine are copied into wasm memory through `tinyasr_alloc` and released with `tinyasr_dealloc`;
 *  - `memory.buffer` is re-read after every call that may grow the memory (a grown buffer detaches old views);
 *  - returned strings are UTF-8 JSON owned by the engine and valid only until its next call, so they are decoded
 *    immediately.
 */

export interface TinyAsrWasm {
	readonly memory: WebAssembly.Memory;
	tinyasr_version(): number;
	tinyasr_alloc(n: number): number;
	tinyasr_dealloc(p: number, n: number): void;
	tinyasr_load(asr: number, asrLen: number, vad: number, vadLen: number, err: number, errLen: number): number;
	tinyasr_set_para(m: number, para: number, paraLen: number, err: number, errLen: number): number;
	tinyasr_free(m: number): void;
	tinyasr_chunk_ms(m: number): number;
	tinyasr_lang_count(m: number): number;
	tinyasr_lang(m: number, i: number): number;
	tinyasr_set_threads(m: number, threads: number): void;
	tinyasr_session_new(m: number, lang: number, clock: number, beam: number, lowCpu: number, err: number, errLen: number): number;
	tinyasr_session_push(s: number, pcm: number, n: number): number;
	tinyasr_session_finish(s: number): number;
	tinyasr_session_lang(s: number): number;
	tinyasr_session_set_context(s: number, title: number, description: number, caption: number, score: number): void;
	tinyasr_session_free(s: number): void;
	tinyasr_clock(): number;
	tinyasr_file_new(m: number, lang: number, beam: number, err: number, errLen: number): number;
	tinyasr_file_set_context(f: number, title: number, description: number, caption: number, score: number): void;
	tinyasr_file_push(f: number, pcm: number, n: number): void;
	tinyasr_file_finish(f: number): void;
	tinyasr_file_lang(f: number): number;
	tinyasr_file_next(f: number): number;
	tinyasr_file_progress(f: number): number;
	tinyasr_file_position(f: number): number;
	tinyasr_file_free(f: number): void;
	tinylid_alloc(n: number): number;
	tinylid_dealloc(p: number, n: number): void;
	tinylid_load(model: number, len: number): number;
	tinylid_free(m: number): void;
	tinylid_num_languages(m: number): number;
	tinylid_language(m: number, i: number): number;
	tinylid_predict(m: number, audio: number, n: number, sampleRate: number, exact: number, probsOut: number): number;
	tinylid_detect(m: number, audio: number, n: number, candidates: number, langOut: number, langLen: number, pOut: number): number;
	tinylid_set_vad(m: number, vad: number, len: number): number;
	tinylid_speech(m: number, audio: number, n: number, out: number): number;
}

export type SimdMode = "relaxed-simd" | "simd128";

/** A wasm build whose bytes failed `WebAssembly.validate` or whose instantiation failed. */
export class WasmUnsupportedError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "WasmUnsupportedError";
	}
}

/**
 * Instantiates the single-thread TinyASR build. `candidates` is tried in order: the relaxed-SIMD build first
 * (about 35 % faster in our measurements, same results), then the plain SIMD128 build. The threaded builds
 * (`tinyasr-mt*.wasm`) are deliberately not used: they need SharedArrayBuffer and cross-origin isolation, which
 * an Obsidian plugin cannot assume on the host's WebView.
 */
export async function instantiateTinyAsr(
	candidates: Array<{ bytes: ArrayBuffer; mode: SimdMode }>,
): Promise<{ wasm: TinyAsrWasm; mode: SimdMode }> {
	const now = () => performance.now() / 1000;
	let lastError: unknown = null;
	for (const { bytes, mode } of candidates) {
		if (!(bytes instanceof ArrayBuffer) || bytes.byteLength === 0) continue;
		let valid = false;
		try {
			valid = WebAssembly.validate(bytes);
		} catch (e) {
			lastError = e;
			continue;
		}
		if (!valid) {
			lastError = new WasmUnsupportedError(`${mode}: WebAssembly.validate returned false`);
			continue;
		}
		try {
			const { instance } = await WebAssembly.instantiate(bytes, { env: { now } });
			const wasm = instance.exports as unknown as TinyAsrWasm;
			if (typeof wasm.tinyasr_version !== "function") throw new WasmUnsupportedError(`${mode}: tinyasr_version missing`);
			return { wasm, mode };
		} catch (e) {
			lastError = e;
		}
	}
	throw new WasmUnsupportedError(
		`No TinyASR WebAssembly build could be instantiated on this device (${lastError instanceof Error ? lastError.message : String(lastError)})`,
	);
}

/** UTF-8 bytes of `s` with the NUL terminator the C API expects. */
export function encodeCString(s: string): Uint8Array {
	return new TextEncoder().encode(s + "\0");
}

/** Reads a NUL-terminated UTF-8 string at `ptr` (0 → null). The bytes are read immediately; the pointer is not kept. */
export function readCString(wasm: TinyAsrWasm, ptr: number): string | null {
	if (!ptr) return null;
	const m = new Uint8Array(wasm.memory.buffer);
	let end = ptr;
	while (end < m.length && m[end]) end++;
	return new TextDecoder().decode(m.subarray(ptr, end));
}

/**
 * Integration: the REAL TinyASR WebAssembly, a REAL model pack and a REAL recording, through EngineCore and the
 * EngineDispatcher — no mocks. Needs the pinned upstream checkout:
 *   TINYASR_UPSTREAM=/path/to/tinyasr@pins.tinyAsrCommit npx vitest run tests/integration
 * Skipped (not failed) when the variable is absent.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resampleAudio } from "@/audio/resampler";
import { downmixToMono, sanitizeSamples } from "@/audio/sanitize";
import { readWav } from "@/audio/wav";
import { EngineCore, EngineError } from "@/engine/engine-core";
import { filePiecesToText } from "@/engine/transcript-reducer";
import { EngineDispatcher } from "@/worker/engine-dispatcher";
import pins from "@/data/pins.json";

const upstream = process.env.TINYASR_UPSTREAM;
const hasUpstream = !!upstream && existsSync(join(upstream, "web/tinyasr.wasm"));
const d = hasUpstream ? describe : describe.skip;
const PACK = "en-ru-uk";

const bytes = (rel: string): ArrayBuffer => {
	const b = readFileSync(join(upstream!, rel));
	return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const gz = (rel: string): ArrayBuffer => {
	const b = gunzipSync(readFileSync(join(upstream!, rel)));
	return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

function fixturePcm(): Float32Array {
	const wav = readWav(readFileSync(new URL("../fixtures/harvard-osr_us_000_0010_8k.wav", import.meta.url)).buffer as ArrayBuffer);
	return sanitizeSamples(resampleAudio(downmixToMono(wav.samples, wav.channels), wav.sampleRate));
}

d("EngineCore with the real engine (pinned commit)", () => {
	let core: EngineCore;
	const pcm = fixturePcm();

	beforeAll(async () => {
		core = await EngineCore.create([
			{ bytes: bytes("web/tinyasr-relaxed.wasm"), mode: "relaxed-simd" },
			{ bytes: bytes("web/tinyasr.wasm"), mode: "simd128" },
		], pins.engineAbiVersion);
		core.setVad(gz("models/silero_vad.onnx.gz"));
		core.loadModel(PACK, gz("models/en-ru-uk.tzf.gz"));
	}, 120_000);

	afterAll(() => {
		core?.dispose();
	});

	it("reports ABI 10 and a SIMD mode", () => {
		expect(core.abiVersion).toBe(10);
		expect(["relaxed-simd", "simd128"]).toContain(core.simdMode);
	});

	it("lists the pack's languages from the engine", () => {
		expect(core.getModelInfo(PACK).languages).toEqual(["en", "ru", "uk"]);
		expect(core.getModelInfo(PACK).chunkMs).toBeGreaterThan(0);
	});

	it("refuses a language the pack lacks and a language list (one language per recognition)", () => {
		expect(() => core.sessionStart(PACK, "fa")).toThrow(EngineError);
		expect(() => core.sessionStart(PACK, "en,ru")).toThrow(/exactly one/i);
		expect(core.hasSession).toBe(false);
	});

	it("resolves a base language to the pack's own code", () => {
		expect(core.resolveLanguage(PACK, "EN")).toBe("en");
	});

	it("transcribes the recording as a live stream (partials, commits, eou) and gets the sentences right", () => {
		expect(core.sessionStart(PACK, "en", 1)).toBe("en");
		const counts: Record<string, number> = {};
		let committed = "";
		const CHUNK = 16000 * 0.5;
		const eat = (events: ReturnType<EngineCore["sessionPush"]>) => {
			for (const e of events) {
				counts[e.type] = (counts[e.type] ?? 0) + 1;
				if (e.type === "commit") for (const w of e.words) committed += w.text + " ";
			}
		};
		for (let off = 0; off < pcm.length; off += CHUNK) eat(core.sessionPush(pcm.subarray(off, Math.min(off + CHUNK, pcm.length))));
		eat(core.sessionFinish());
		expect(counts.partial).toBeGreaterThan(0);
		expect(counts.commit).toBeGreaterThan(5);
		expect(core.hasSession).toBe(false);
		const lower = committed.toLowerCase();
		expect(lower).toContain("chicken leg");
		expect(lower).toContain("rare dish");
		expect(lower).toContain("lemon");
	});

	it("transcribes the same recording through the file API with word timestamps", () => {
		core.fileStart(PACK, "en", 1);
		const pieces = core.filePush(pcm).concat(core.fileFinish());
		expect(pieces.length).toBeGreaterThan(60);
		expect(core.hasFile).toBe(false);
		for (const p of pieces) {
			expect(typeof p.text).toBe("string");
			expect(p.end).toBeGreaterThanOrEqual(p.start);
		}
		const text = filePiecesToText(pieces).toLowerCase();
		expect(text).toContain("chicken leg");
		expect(pieces[pieces.length - 1]!.end).toBeGreaterThan(30);
		expect(pieces[pieces.length - 1]!.end).toBeLessThan(36);
	});

	it("detects the language with tinylid among the installed packs' codes", () => {
		const lidLangs = core.loadLid(gz("models/tinylid.bin.gz"));
		expect(lidLangs).toContain("en");
		expect(lidLangs).toContain("other");
		const r = core.detectLanguage(pcm.subarray(0, 16000 * 10), ["en", "ru", "uk", "fa"]);
		expect(r).not.toBeNull();
		expect(r!.language).toBe("en");
		expect(r!.p).toBeGreaterThan(0.5);
		const wrong = core.detectLanguage(pcm.subarray(0, 16000 * 10), ["ru", "uk"]);
		expect(wrong === null || wrong.p < 0.9).toBe(true);
	});

	it("refuses a second session while one is running", () => {
		core.sessionStart(PACK, "en");
		expect(() => core.sessionStart(PACK, "en")).toThrow(EngineError);
		core.sessionCancel();
		expect(core.hasSession).toBe(false);
	});

	it("unloads and reloads a pack", () => {
		core.unloadModel(PACK);
		expect(core.loadedModelIds).not.toContain(PACK);
		core.loadModel(PACK, gz("models/en-ru-uk.tzf.gz"));
		expect(core.loadedModelIds).toContain(PACK);
	});

	it("is disposed cleanly", () => {
		core.dispose();
		expect(core.isDisposed).toBe(true);
		expect(() => core.sessionPush(new Float32Array(16))).toThrow(EngineError);
	});
});

d("EngineDispatcher (the Worker's handler) with the real engine", () => {
	it("runs the protocol end to end", async () => {
		const disp = new EngineDispatcher();
		const b64 = (rel: string) => readFileSync(join(upstream!, rel)).toString("base64");
		const ready = await disp.handle({ id: 1, type: "INIT", wasmRelaxedB64: b64("web/tinyasr-relaxed.wasm"), wasmPlainB64: b64("web/tinyasr.wasm"), mode: "inline" });
		expect(ready.type).toBe("READY");
		expect((await disp.handle({ id: 2, type: "SET_VAD", vad: gz("models/silero_vad.onnx.gz") })).type).toBe("OK");
		expect((await disp.handle({ id: 3, type: "LOAD_MODEL", modelId: PACK, asr: gz("models/en-ru-uk.tzf.gz") })).type).toBe("MODEL_LOADED");
		const wav = readWav(readFileSync(new URL("../fixtures/harvard-osr_us_000_0010_8k.wav", import.meta.url)).buffer as ArrayBuffer);
		const pcm = resampleAudio(downmixToMono(wav.samples, wav.channels), wav.sampleRate);
		const chunk = (n: number) => pcm.subarray(0, 16000 * n).buffer.slice(0) as ArrayBuffer;
		expect(await disp.handle({ id: 4, type: "SESSION_START", modelId: PACK, languageCode: "en", beam: 1 })).toMatchObject({ type: "SESSION_STARTED", language: "en" });
		const ev = await disp.handle({ id: 5, type: "SESSION_PUSH", samples: chunk(3) });
		expect(ev.type).toBe("EVENTS");
		expect((await disp.handle({ id: 6, type: "SESSION_FINISH" })).type).toBe("EVENTS");
		const bad = await disp.handle({ id: 7, type: "SESSION_START", modelId: PACK, languageCode: "fa", beam: 1 });
		expect(bad.type).toBe("ERROR");
		expect((await disp.handle({ id: 8, type: "DISPOSE" })).type).toBe("DISPOSED");
	});
});

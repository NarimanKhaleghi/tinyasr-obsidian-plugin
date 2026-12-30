/**
 * Integration (optional): real TinyASR + real Persian speech. Needs the pinned upstream checkout with the `fa` and
 * `en-fa` models plus a 16 kHz mono WAV recording of Persian speech:
 *
 *   TINYASR_UPSTREAM=/path/to/pinned-clone TINYASR_PERSIAN_AUDIO=/path/to/persian.wav npx vitest run tests/integration/persian.test.ts
 *
 * Skipped (not failed) when either variable is absent. See docs/TESTING.md for how this was checked manually.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readWav } from "@/audio/wav";
import { downmixToMono, sanitizeSamples } from "@/audio/sanitize";
import { resampleAudio } from "@/audio/resampler";
import { EngineCore } from "@/engine/engine-core";
import { filePiecesToText } from "@/engine/transcript-reducer";
import pins from "@/data/pins.json";

const upstream = process.env.TINYASR_UPSTREAM;
const audio = process.env.TINYASR_PERSIAN_AUDIO;
const hasFixtures =
	!!upstream &&
	!!audio &&
	existsSync(join(upstream, "web/tinyasr.wasm")) &&
	existsSync(join(upstream, "models/fa.tzf.gz")) &&
	existsSync(join(upstream, "models/en-fa.tzf.gz")) &&
	existsSync(audio);
const d = hasFixtures ? describe : describe.skip;

const bytes = (rel: string): ArrayBuffer => {
	const b = readFileSync(join(upstream!, rel));
	return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const gz = (rel: string): ArrayBuffer => {
	const b = gunzipSync(readFileSync(join(upstream!, rel)));
	return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

d("EngineCore with real Persian speech", () => {
	it("detects Persian with tinylid and transcribes the recording with both the fa and en-fa packs", async () => {
		const wav = readWav(readFileSync(audio!).buffer as ArrayBuffer);
		const pcm = sanitizeSamples(resampleAudio(downmixToMono(wav.samples, wav.channels), wav.sampleRate));
		const core = await EngineCore.create(
			[
				{ bytes: bytes("web/tinyasr-relaxed.wasm"), mode: "relaxed-simd" },
				{ bytes: bytes("web/tinyasr.wasm"), mode: "simd128" },
			],
			pins.engineAbiVersion,
		);
		try {
			core.setVad(gz("models/silero_vad.onnx.gz"));
			expect(core.loadLid(gz("models/tinylid.bin.gz"))).toContain("fa");
			const lid = core.detectLanguage(pcm.subarray(0, 16000 * 10), ["en", "fa"]);
			expect(lid?.language).toBe("fa");
			expect(lid!.p).toBeGreaterThan(0.5);

			for (const pack of ["en-fa", "fa"]) {
				core.loadModel(pack, gz(`models/${pack}.tzf.gz`));
				expect(core.getModelInfo(pack).languages).toContain("fa");
				core.fileStart(pack, "fa", 1);
				const text = filePiecesToText(core.filePush(pcm).concat(core.fileFinish()));
				expect(text).toContain("سلام");
				expect(text).toContain("فارسی");
				expect(text).toContain("دیکته");
				expect(text).toContain("."); // Latin full stop inserted by the model, not reversed punctuation
				core.unloadModel(pack);
			}
		} finally {
			core.dispose();
		}
	}, 240_000);
});

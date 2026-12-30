import { describe, expect, it } from "vitest";
import { LinearResampler, resampleAudio, TARGET_SAMPLE_RATE } from "@/audio/resampler";

function sine(rate: number, seconds: number, freq = 440): Float32Array {
	const n = Math.round(rate * seconds);
	const out = new Float32Array(n);
	for (let i = 0; i < n; i++) out[i] = 0.5 * Math.sin((2 * Math.PI * freq * i) / rate);
	return out;
}

describe("LinearResampler", () => {
	it("targets 16 kHz", () => {
		expect(TARGET_SAMPLE_RATE).toBe(16000);
	});

	it.each([
		[48000, 3],
		[44100, 2.75625],
		[22050, 1.378125],
		[32000, 2],
		[8000, 0.5],
		[16000, 1],
	])("resamples %i Hz to ~%f seconds of output", (rate, seconds) => {
		const out = resampleAudio(sine(rate, seconds), rate);
		const expected = seconds * TARGET_SAMPLE_RATE;
		expect(out.length).toBeGreaterThanOrEqual(expected - 2);
		expect(out.length).toBeLessThanOrEqual(expected + 2);
	});

	it("keeps a 440 Hz tone at 440 Hz after 48 kHz → 16 kHz", () => {
		const out = resampleAudio(sine(48000, 2), 48000);
		// count zero crossings with positive slope in the second second
		let crossings = 0;
		const start = TARGET_SAMPLE_RATE, end = out.length - 1;
		for (let i = start + 1; i < end; i++) if (out[i - 1] <= 0 && out[i] > 0) crossings++;
		const hz = crossings / ((end - start) / TARGET_SAMPLE_RATE);
		expect(hz).toBeGreaterThan(435);
		expect(hz).toBeLessThan(445);
	});

	it("produces identical output when fed in random-sized blocks vs. one block (streaming == whole file)", () => {
		const input = sine(48000, 1.5, 300);
		const whole = resampleAudio(input, 48000);
		// deterministic pseudo-random block sizes
		const r = new LinearResampler(48000);
		const parts: Float32Array[] = [];
		let seed = 7;
		let off = 0;
		while (off < input.length) {
			seed = (seed * 1103515245 + 12345) & 0x7fffffff;
			const n = 1 + (seed % 977);
			parts.push(r.push(input.subarray(off, Math.min(off + n, input.length))));
			off += n;
		}
		const total = parts.reduce((a, p) => a + p.length, 0);
		const streamed = new Float32Array(total);
		let o = 0;
		for (const p of parts) { streamed.set(p, o); o += p.length; }
		expect(total).toBe(whole.length);
		for (let i = 0; i < total; i++) expect(streamed[i]).toBeCloseTo(whole[i], 5);
	});

	it("does not invent samples on flush", () => {
		const r = new LinearResampler(48000);
		r.push(sine(48000, 0.1));
		expect(r.flush().length).toBe(0);
	});

	it("passes audio through unchanged at 16 kHz", () => {
		const input = sine(16000, 0.25);
		expect(resampleAudio(input, 16000)).toBe(input);
	});

	it("rejects an invalid rate", () => {
		expect(() => new LinearResampler(0)).toThrow();
	});
});

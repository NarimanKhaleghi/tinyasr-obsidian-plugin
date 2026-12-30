import { describe, expect, it } from "vitest";
import { downmixPlanarToMono, downmixToMono, peakLevel, rmsLevel, sanitizeSamples } from "@/audio/sanitize";

describe("sanitizeSamples", () => {
	it("replaces NaN and infinities with 0", () => {
		const out = sanitizeSamples(Float32Array.from([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0.25]));
		expect([...out]).toEqual([0, 0, 0, 0.25]);
	});
	it("clamps to [-1, 1]", () => {
		const out = sanitizeSamples(Float32Array.from([2, -2, 1, -1, 0.5]));
		expect([...out]).toEqual([1, -1, 1, -1, 0.5]);
	});
	it("keeps values inside the range", () => {
		const out = sanitizeSamples(Float32Array.from([-0.99, 0.01, 0.99]));
		expect(out.length).toBe(3);
		expect(out[0]).toBeCloseTo(-0.99, 6);
		expect(out[1]).toBeCloseTo(0.01, 6);
		expect(out[2]).toBeCloseTo(0.99, 6);
	});
});

describe("downmix", () => {
	it("averages interleaved stereo", () => {
		expect([...downmixToMono(Float32Array.from([1, -1, 0.5, 0.5, 0.25, -0.25]), 2)]).toEqual([0, 0.5, 0]);
	});
	it("returns mono input as is", () => {
		const m = Float32Array.from([0.1, 0.2]);
		expect(downmixToMono(m, 1)).toBe(m);
	});
	it("averages planar channels", () => {
		expect([...downmixPlanarToMono([Float32Array.from([1, 0]), Float32Array.from([0, 1])])]).toEqual([0.5, 0.5]);
	});
});

describe("levels", () => {
	it("computes peak and RMS", () => {
		const s = Float32Array.from([0, 0.5, -1, 0.5]);
		expect(peakLevel(s)).toBe(1);
		expect(rmsLevel(s)).toBeCloseTo(Math.sqrt((0 + 0.25 + 1 + 0.25) / 4), 6);
		expect(rmsLevel(new Float32Array(0))).toBe(0);
	});
});

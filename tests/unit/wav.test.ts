import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { encodeWav16, isWav, readWav, UnsupportedWavError } from "@/audio/wav";

const fixtureBuf = readFileSync(new URL("../fixtures/harvard-osr_us_000_0010_8k.wav", import.meta.url));
// Node's Buffer may be a view into a pooled ArrayBuffer: hand over an exact ArrayBuffer copy.
const fixture = fixtureBuf.buffer.slice(fixtureBuf.byteOffset, fixtureBuf.byteOffset + fixtureBuf.byteLength) as ArrayBuffer;

function buildWav(format: number, bits: number, channels: number, rate: number, payload: Uint8Array): ArrayBuffer {
	const buf = new ArrayBuffer(44 + payload.length);
	const v = new DataView(buf);
	const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
	w(0, "RIFF"); v.setUint32(4, 36 + payload.length, true); w(8, "WAVE"); w(12, "fmt ");
	v.setUint32(16, 16, true); v.setUint16(20, format, true); v.setUint16(22, channels, true);
	v.setUint32(24, rate, true); v.setUint32(28, rate * channels * bits / 8, true);
	v.setUint16(32, (channels * bits) / 8, true); v.setUint16(34, bits, true);
	w(36, "data"); v.setUint32(40, payload.length, true);
	new Uint8Array(buf, 44).set(payload);
	return buf;
}

describe("readWav", () => {
	it("parses the real 8 kHz 16-bit fixture", () => {
		expect(isWav(new Uint8Array(fixture))).toBe(true);
		const info = readWav(fixture);
		expect(info.sampleRate).toBe(8000);
		expect(info.channels).toBe(1);
		expect(info.duration).toBeCloseTo(33.623, 2);
		expect(info.samples.length).toBe(Math.round(info.duration * 8000));
		// values are inside [-1, 1]
		let max = 0;
		for (const s of info.samples) max = Math.max(max, Math.abs(s));
		expect(max).toBeGreaterThan(0.1);
		expect(max).toBeLessThanOrEqual(1);
	});

	it("decodes 16-bit PCM values", () => {
		const p = new Uint8Array(4);
		new DataView(p.buffer).setInt16(0, 32767, true);
		new DataView(p.buffer).setInt16(2, -32768, true);
		const info = readWav(buildWav(1, 16, 1, 16000, p));
		expect(info.samples[0]).toBeCloseTo(32767 / 32768, 6);
		expect(info.samples[1]).toBe(-1);
	});

	it("decodes 8-bit unsigned PCM", () => {
		const info = readWav(buildWav(1, 8, 1, 16000, Uint8Array.from([255, 0, 128])));
		expect(info.samples[0]).toBeCloseTo(127 / 128, 6);
		expect(info.samples[1]).toBe(-1);
		expect(info.samples[2]).toBe(0);
	});

	it("decodes 24-bit PCM", () => {
		const info = readWav(buildWav(1, 24, 1, 16000, Uint8Array.from([0xff, 0xff, 0x7f, 0, 0, 0x80])));
		expect(info.samples[0]).toBeCloseTo(8388607 / 8388608, 6);
		expect(info.samples[1]).toBe(-1);
	});

	it("decodes 32-bit float PCM (format 3 and WAVE_FORMAT_EXTENSIBLE)", () => {
		const p = new Uint8Array(8);
		new DataView(p.buffer).setFloat32(0, -0.5, true);
		new DataView(p.buffer).setFloat32(4, 0.25, true);
		expect([...readWav(buildWav(3, 32, 1, 16000, p)).samples]).toEqual([-0.5, 0.25]);
		expect([...readWav(buildWav(0xfffe, 32, 1, 16000, p)).samples]).toEqual([-0.5, 0.25]);
	});

	it("keeps stereo interleaved for the caller to downmix", () => {
		const info = readWav(buildWav(1, 16, 2, 16000, new Uint8Array(8)));
		expect(info.channels).toBe(2);
		expect(info.samples.length).toBe(4);
	});

	it("rejects non-WAV data and unsupported encodings", () => {
		expect(() => readWav(new ArrayBuffer(100))).toThrow(UnsupportedWavError);
		expect(isWav(new Uint8Array(12))).toBe(false);
		expect(() => readWav(buildWav(1, 12, 1, 16000, new Uint8Array(4)))).toThrow(/Unsupported WAV encoding/);
	});
});

describe("encodeWav16", () => {
	it("round-trips through readWav", () => {
		const src = Float32Array.from([0, 0.5, -0.5, 1, -1, 0.123]);
		const wav = encodeWav16(src, 16000);
		const back = readWav(wav);
		expect(back.sampleRate).toBe(16000);
		expect(back.channels).toBe(1);
		expect(back.samples.length).toBe(src.length);
		for (let i = 0; i < src.length; i++) expect(back.samples[i]).toBeCloseTo(src[i], 3);
	});
});

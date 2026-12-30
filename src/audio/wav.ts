/**
 * Minimal RIFF/WAVE reader for PCM files (the format every platform decodes without a codec). Pure; reads an
 * ArrayBuffer and returns mono float32 at the file's rate (the caller resamples). Other containers (MP3, M4A,
 * OGG, WebM) go through the host's `decodeAudioData` instead.
 */
export interface WavInfo {
	samples: Float32Array;
	sampleRate: number;
	channels: number;
	/** seconds */
	duration: number;
}

export class UnsupportedWavError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "UnsupportedWavError";
	}
}

export function isWav(bytes: Uint8Array): boolean {
	return bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45;
}

export function readWav(buffer: ArrayBuffer): WavInfo {
	const v = new DataView(buffer);
	if (v.getUint32(0, true) !== 0x46464952 || v.getUint32(8, true) !== 0x45564157) throw new UnsupportedWavError("Not a RIFF/WAVE file");
	let fmt: { format: number; channels: number; sampleRate: number; bits: number } | null = null;
	let data: { offset: number; size: number } | null = null;
	for (let off = 12; off + 8 <= buffer.byteLength; ) {
		const id = v.getUint32(off, true);
		const size = v.getUint32(off + 4, true);
		const body = off + 8;
		if (id === 0x20746d66) {
			fmt = {
				format: v.getUint16(body, true),
				channels: v.getUint16(body + 2, true),
				sampleRate: v.getUint32(body + 4, true),
				bits: v.getUint16(body + 14, true),
			};
		} else if (id === 0x61746164) {
			data = { offset: body, size: Math.min(size, buffer.byteLength - body) };
			if (fmt) break;
		}
		off = body + size + (size & 1);
	}
	if (!fmt || !data) throw new UnsupportedWavError("WAV file has no fmt or data chunk");
	if (fmt.sampleRate <= 0 || fmt.channels <= 0) throw new UnsupportedWavError("WAV file has an invalid header");
	const { format, channels, sampleRate, bits } = fmt;
	const bytes = new Uint8Array(buffer, data.offset, data.size);
	let raw: Float32Array;
	if (format === 1 && bits === 16) {
		const n = Math.floor(bytes.length / 2);
		raw = new Float32Array(n);
		const dv = new DataView(buffer, data.offset, n * 2);
		for (let i = 0; i < n; i++) raw[i] = dv.getInt16(i * 2, true) / 32768;
	} else if (format === 1 && bits === 8) {
		const n = bytes.length;
		raw = new Float32Array(n);
		for (let i = 0; i < n; i++) raw[i] = (bytes[i] - 128) / 128;
	} else if (format === 1 && bits === 24) {
		const n = Math.floor(bytes.length / 3);
		raw = new Float32Array(n);
		for (let i = 0; i < n; i++) {
			const o = i * 3;
			let s = bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16);
			if (s & 0x800000) s |= ~0xffffff;
			raw[i] = s / 8388608;
		}
	} else if (format === 1 && bits === 32) {
		const n = Math.floor(bytes.length / 4);
		raw = new Float32Array(n);
		const dv = new DataView(buffer, data.offset, n * 4);
		for (let i = 0; i < n; i++) raw[i] = dv.getInt32(i * 4, true) / 2147483648;
	} else if ((format === 3 || format === 0xfffe) && bits === 32) {
		const n = Math.floor(bytes.length / 4);
		raw = new Float32Array(n);
		const dv = new DataView(buffer, data.offset, n * 4);
		for (let i = 0; i < n; i++) raw[i] = dv.getFloat32(i * 4, true);
	} else {
		throw new UnsupportedWavError(`Unsupported WAV encoding: format ${format}, ${bits}-bit`);
	}
	return { samples: raw, sampleRate, channels, duration: raw.length / channels / sampleRate };
}

/** Encodes mono 16 kHz float32 as a 16-bit PCM WAV (used only when the user opts in to keeping the recording). */
export function encodeWav16(samples: Float32Array, sampleRate: number): ArrayBuffer {
	const bytes = 44 + samples.length * 2;
	const buf = new ArrayBuffer(bytes);
	const v = new DataView(buf);
	const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
	w(0, "RIFF");
	v.setUint32(4, bytes - 8, true);
	w(8, "WAVE");
	w(12, "fmt ");
	v.setUint32(16, 16, true);
	v.setUint16(20, 1, true);
	v.setUint16(22, 1, true);
	v.setUint32(24, sampleRate, true);
	v.setUint32(28, sampleRate * 2, true);
	v.setUint16(32, 2, true);
	v.setUint16(34, 16, true);
	w(36, "data");
	v.setUint32(40, samples.length * 2, true);
	for (let i = 0; i < samples.length; i++) {
		let s = Math.max(-1, Math.min(1, samples[i]));
		s = s < 0 ? s * 0x8000 : s * 0x7fff;
		v.setInt16(44 + i * 2, Math.round(s), true);
	}
	return buf;
}

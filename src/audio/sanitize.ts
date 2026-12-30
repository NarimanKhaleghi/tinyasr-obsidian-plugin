/**
 * Sample sanitation and channel handling required before anything reaches the engine (spec §10.3):
 * NaN/Infinity → 0, out-of-range → clamped to [-1, 1], N channels → mono by averaging.
 */
export function sanitizeSamples(input: Float32Array, out?: Float32Array): Float32Array {
	const o = out ?? new Float32Array(input.length);
	for (let i = 0; i < input.length; i++) {
		let v = input[i];
		if (Number.isNaN(v) || !Number.isFinite(v)) v = 0;
		else if (v > 1) v = 1;
		else if (v < -1) v = -1;
		o[i] = v;
	}
	return o;
}

/** Interleaved multi-channel PCM → mono (mean of the channels). */
export function downmixToMono(interleaved: Float32Array, channels: number): Float32Array {
	if (channels <= 1) return interleaved;
	const frames = Math.floor(interleaved.length / channels);
	const out = new Float32Array(frames);
	for (let i = 0; i < frames; i++) {
		let sum = 0;
		const base = i * channels;
		for (let c = 0; c < channels; c++) sum += interleaved[base + c];
		out[i] = sum / channels;
	}
	return out;
}

/** Planar channel arrays → mono. */
export function downmixPlanarToMono(channels: Float32Array[]): Float32Array {
	if (channels.length === 0) return new Float32Array(0);
	if (channels.length === 1) return channels[0];
	const n = Math.min(...channels.map(c => c.length));
	const out = new Float32Array(n);
	for (let i = 0; i < n; i++) {
		let sum = 0;
		for (const ch of channels) sum += ch[i];
		out[i] = sum / channels.length;
	}
	return out;
}

/** Peak absolute value; a quick "is there any signal at all" check. */
export function peakLevel(samples: Float32Array): number {
	let p = 0;
	for (let i = 0; i < samples.length; i++) {
		const a = Math.abs(samples[i]);
		if (a > p) p = a;
	}
	return p;
}

/** RMS level (0..1). */
export function rmsLevel(samples: Float32Array): number {
	if (samples.length === 0) return 0;
	let s = 0;
	for (let i = 0; i < samples.length; i++) s += samples[i] * samples[i];
	return Math.sqrt(s / samples.length);
}

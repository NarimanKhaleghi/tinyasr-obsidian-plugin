/**
 * Resampling to the engine's 16 kHz mono float32 contract. Pure functions with explicit state so the same code
 * serves a whole file and a live microphone stream chunk by chunk.
 *
 * Algorithm (ADR-0004): the one the upstream demo uses with this model (web/index.html, openMic) — a 3-tap
 * moving average when downsampling by 2× or more (a cheap anti-aliasing filter), then linear interpolation at
 * the fractional positions of the target rate. Upsampling (e.g. 8 kHz → 16 kHz) uses plain linear interpolation.
 *
 * The 3-tap average needs the NEXT raw sample, so a streaming push defers its last raw sample to the next push
 * (a three-sample carry). With that carry, feeding a recording in arbitrary blocks gives output identical to
 * resampling it in one block — the unit tests assert this.
 */

export const TARGET_SAMPLE_RATE = 16000;

export interface StreamResampler {
	/** Feeds samples (any block size) and returns the 16 kHz samples that became available. */
	push(block: Float32Array): Float32Array;
	readonly inputRate: number;
}

export class LinearResampler implements StreamResampler {
	readonly inputRate: number;
	private readonly ratio: number;
	private readonly prefilter: boolean;
	/** Position of the next output sample in input-sample units relative to the current block (may be negative). */
	private t = 0;
	/** The last three raw samples of the previous block: raw[-3], raw[-2], raw[-1] (zeros before the first block). */
	private carry = [0, 0, 0];
	private started = false;

	constructor(inputRate: number, private readonly outputRate = TARGET_SAMPLE_RATE) {
		if (!(inputRate > 0)) throw new Error(`Invalid sample rate ${inputRate}`);
		this.inputRate = inputRate;
		this.ratio = inputRate / outputRate;
		this.prefilter = this.ratio >= 2;
	}

	push(block: Float32Array): Float32Array {
		const n = block.length;
		if (n === 0) return new Float32Array(0);
		if (!this.started) {
			this.started = true;
			this.t = 0;
		}
		const out: number[] = [];
		if (!this.prefilter) {
			// raw values only; raw[-1] is the last carried sample
			while (this.t < n - 1) {
				const k = Math.floor(this.t);
				const f = this.t - k;
				const a = k < 0 ? this.carry[2] : block[k];
				const b = block[k + 1];
				out.push(a + (b - a) * f);
				this.t += this.ratio;
			}
		} else {
			// filtered[k] = (raw[k-1] + raw[k] + raw[k+1]) / 3 for k in [-2, n-2]; raw[-3..-1] come from the carry.
			// raw[n-1] is left for the next push (its right neighbour is not here yet).
			const limit = n - 2;
			while (this.t < limit) {
				const k = Math.floor(this.t);
				const f = this.t - k;
				const fa = this.filteredAt(block, n, k);
				const fb = this.filteredAt(block, n, k + 1);
				out.push(fa + (fb - fa) * f);
				this.t += this.ratio;
			}
		}
		this.t -= n;
		const raw = (i: number) => (i < 0 ? this.carry[3 + i] : block[i]);
		const c = n >= 3 ? [block[n - 3], block[n - 2], block[n - 1]] : n === 2 ? [raw(-1), block[0], block[1]] : [raw(-2), raw(-1), block[0]];
		this.carry = c;
		return out.length ? Float32Array.from(out) : new Float32Array(0);
	}

	/** 3-tap average at raw index k (−2 ≤ k ≤ n−2). */
	private filteredAt(block: Float32Array, n: number, k: number): number {
		const raw = (i: number) => (i < 0 ? this.carry[3 + i] : block[i]);
		return (raw(k - 1) + raw(k) + raw(k + 1)) / 3;
	}

	/** No tail is synthesized: samples beyond the last input would be invented data. */
	flush(): Float32Array {
		return new Float32Array(0);
	}
}

/** Resamples a complete recording in one call. */
export function resampleAudio(input: Float32Array, inputRate: number, outputRate = TARGET_SAMPLE_RATE): Float32Array {
	if (inputRate === outputRate) return input;
	return new LinearResampler(inputRate, outputRate).push(input);
}

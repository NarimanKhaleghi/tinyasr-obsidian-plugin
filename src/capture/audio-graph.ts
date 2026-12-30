/**
 * Streams a MediaStream's audio to a callback as raw device-rate float32 blocks, in the main thread.
 *
 * Preferred path: an AudioWorklet that accumulates 1024 frames and posts them (transferable). Fallback: a
 * ScriptProcessorNode (deprecated but present in every WebView). Resampling to 16 kHz happens afterwards with the
 * tested LinearResampler — ONE implementation for microphone, system audio and files.
 *
 * The AudioContext runs at the device's own rate: forcing 16 kHz produces silence on some setups (upstream's
 * finding), so the rate is read from the context and resampling is done in the pipeline.
 */

const WORKLET_SOURCE = `class P extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(1024); this.n = 0; }
  process(inputs) {
    const c = inputs[0] && inputs[0][0];
    if (!c) return true;
    let i = 0;
    while (i < c.length) {
      const take = Math.min(c.length - i, this.buf.length - this.n);
      this.buf.set(c.subarray(i, i + take), this.n);
      this.n += take; i += take;
      if (this.n === this.buf.length) {
        const out = this.buf;
        this.buf = new Float32Array(1024); this.n = 0;
        this.port.postMessage(out, [out.buffer]);
      }
    }
    return true;
  }
}
registerProcessor("tinyasr-tap", P);
`;

export class StreamAudioGraph {
	readonly sampleRate: number;
	private ctx: AudioContext;
	private node: AudioNode | null = null;
	private source: MediaStreamAudioSourceNode | null = null;
	private url: string | null = null;
	private port: MessagePort | null = null;
	private readonly onChunk: (block: Float32Array) => void;
	/** Which path was taken ("worklet" or "script-processor"), for the diagnostics view. */
	readonly path: "worklet" | "script-processor";
	private muted: GainNode | null = null;

	private constructor(ctx: AudioContext, path: "worklet" | "script-processor", onChunk: (block: Float32Array) => void) {
		this.ctx = ctx;
		this.path = path;
		this.onChunk = onChunk;
		this.sampleRate = ctx.sampleRate;
	}

	static async create(stream: MediaStream, onChunk: (block: Float32Array) => void): Promise<StreamAudioGraph> {
		const ctx = new AudioContext();
		// 1) AudioWorklet from a Blob URL
		if (ctx.audioWorklet && typeof AudioWorkletNode === "function") {
			let url: string | null = null;
			try {
				url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: "text/javascript" }));
				await ctx.audioWorklet.addModule(url);
				const graph = new StreamAudioGraph(ctx, "worklet", onChunk);
				graph.url = url;
				const node = new AudioWorkletNode(ctx, "tinyasr-tap", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
				node.port.onmessage = (ev: MessageEvent<Float32Array>) => onChunk(ev.data);
				graph.port = node.port;
				graph.node = node;
				graph.source = ctx.createMediaStreamSource(stream);
				graph.source.connect(node);
				// a worklet needs an output to be pulled by the graph; keep it silent
				const muted = ctx.createGain();
				muted.gain.value = 0;
				node.connect(muted).connect(ctx.destination);
				graph.muted = muted;
				if (ctx.state === "suspended") await ctx.resume();
				return graph;
			} catch (e) {
				URL.revokeObjectURL(url ?? "");
				try { await ctx.close(); } catch { /* ignore */ }
				// fall through to the ScriptProcessor on a fresh context
				return StreamAudioGraph.createWithScriptProcessor(stream, onChunk, e);
			}
		}
		return StreamAudioGraph.createWithScriptProcessor(stream, onChunk, new Error("AudioWorklet unavailable"));
	}

	private static async createWithScriptProcessor(stream: MediaStream, onChunk: (block: Float32Array) => void, _reason: unknown): Promise<StreamAudioGraph> {
		const ctx = new AudioContext();
		const graph = new StreamAudioGraph(ctx, "script-processor", onChunk);
		const node = ctx.createScriptProcessor(4096, 1, 1);
		node.onaudioprocess = (ev: AudioProcessingEvent) => {
			const input = ev.inputBuffer.getChannelData(0);
			onChunk(input.slice(0));
		};
		graph.node = node;
		graph.source = ctx.createMediaStreamSource(stream);
		graph.source.connect(node);
		// a ScriptProcessor only runs while connected to the destination; mute it
		const muted = ctx.createGain();
		muted.gain.value = 0;
		node.connect(muted).connect(ctx.destination);
		graph.muted = muted;
		if (ctx.state === "suspended") await ctx.resume();
		return graph;
	}

	/** Stops everything: the node, the source, the context and the Blob URL. Idempotent. */
	close(): void {
		try {
			this.port?.close();
		} catch { /* ignore */ }
		this.port = null;
		try {
			this.node?.disconnect();
		} catch { /* ignore */ }
		this.node = null;
		try {
			this.source?.disconnect();
		} catch { /* ignore */ }
		this.source = null;
		try {
			this.muted?.disconnect();
		} catch { /* ignore */ }
		this.muted = null;
		if (this.url) URL.revokeObjectURL(this.url);
		this.url = null;
		const ctx = this.ctx;
		this.ctx = null as unknown as AudioContext;
		ctx.close().catch(() => undefined);
	}
}

/** Stops every track of a stream (the permission-releasing step for microphone and screen capture). */
export function stopStream(stream: MediaStream | null | undefined): void {
	stream?.getTracks().forEach(t => t.stop());
}

/**
 * Microphone input (spec FR-AUD-001, §10.1, §11.4): permission is requested only when the user starts dictation,
 * through a direct user gesture. The browser's echo cancellation / noise suppression / gain control are OFF by
 * default ("raw") because the model was trained on raw audio; the user can switch them on.
 */
import { StreamAudioGraph, stopStream } from "@/capture/audio-graph";

export class MicrophoneError extends Error {
	constructor(
		message: string,
		readonly code: "not-supported" | "not-allowed" | "not-found" | "no-track" | "aborted" | "unknown",
	) {
		super(message);
		this.name = "MicrophoneError";
	}
}

export interface MicrophoneHandle {
	/** "worklet" (preferred) or "script-processor" */
	readonly path: "worklet" | "script-processor";
	sampleRate: number;
	/** Frees every track, node and the AudioContext. Idempotent. */
	close(): void;
}

/** Opens the microphone; `onChunk` receives raw device-rate mono blocks until `close()`. */
export async function openMicrophone(
	options: { raw: boolean; deviceId?: string | null; signal?: AbortSignal },
	onChunk: (block: Float32Array) => void,
): Promise<MicrophoneHandle> {
	const md = navigator.mediaDevices;
	if (!md || typeof md.getUserMedia !== "function") throw new MicrophoneError("This device cannot record audio (getUserMedia is unavailable). You can still transcribe an audio file.", "not-supported");
	if (options.signal?.aborted) throw new MicrophoneError("Cancelled", "aborted");
	const audio: MediaTrackConstraints = options.raw
		? { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
		: { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
	if (options.deviceId) audio.deviceId = { exact: options.deviceId };
	let stream: MediaStream;
	try {
		stream = await md.getUserMedia({ audio, video: false });
	} catch (e) {
		const name = e instanceof DOMException ? e.name : "";
		if (name === "NotAllowedError" || name === "SecurityError") {
			throw new MicrophoneError("Microphone permission was denied. Allow microphone access for Obsidian in your system settings, or transcribe an audio file instead.", "not-allowed");
		}
		if (name === "NotFoundError" || name === "OverconstrainedError") {
			throw new MicrophoneError("No microphone was found" + (options.deviceId ? ` (${options.deviceId})` : "") + ".", "not-found");
		}
		if (name === "AbortError") throw new MicrophoneError("The microphone could not be started (aborted by the system).", "aborted");
		throw new MicrophoneError(`Could not open the microphone: ${e instanceof Error ? e.message : String(e)}`, "unknown");
	}
	if (!stream.getAudioTracks().length) {
		stopStream(stream);
		throw new MicrophoneError("The microphone returned no audio track.", "no-track");
	}
	try {
		const graph = await StreamAudioGraph.create(stream, onChunk);
		let closed = false;
		return {
			path: graph.path,
			sampleRate: graph.sampleRate,
			close: () => {
				if (closed) return;
				closed = true;
				graph.close();
				stopStream(stream);
			},
		};
	} catch (e) {
		stopStream(stream);
		throw new MicrophoneError(`Could not start audio processing: ${e instanceof Error ? e.message : String(e)}`, "unknown");
	}
}

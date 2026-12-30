/**
 * System / tab / screen audio (spec §4.2, §5.4, FR-AUD-011) — EXPERIMENTAL and best effort.
 *
 * `getDisplayMedia()` with `audio: true` is not supported uniformly: the user may have to tick "Share audio", some
 * platforms never deliver an audio track, and Obsidian's mobile WebViews do not offer it at all. This adapter
 * therefore checks for a REAL audio track after the user picks a source and releases everything immediately when
 * there is none, with a message that points to the microphone and file paths.
 */
import { StreamAudioGraph, stopStream } from "@/capture/audio-graph";

export class SystemAudioError extends Error {
	constructor(
		message: string,
		readonly code: "not-supported" | "not-allowed" | "no-audio-track" | "aborted" | "unknown",
	) {
		super(message);
		this.name = "SystemAudioError";
	}
}

export interface SystemAudioHandle {
	sampleRate: number;
	close(): void;
}

export function systemAudioSupported(): boolean {
	return typeof navigator !== "undefined" && !!navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === "function";
}

export async function openSystemAudio(onChunk: (block: Float32Array) => void): Promise<SystemAudioHandle> {
	const md = navigator.mediaDevices;
	if (!md || typeof md.getDisplayMedia !== "function") {
		throw new SystemAudioError("System audio capture is not available on this device. Use the microphone or an audio file instead.", "not-supported");
	}
	let stream: MediaStream;
	try {
		stream = await md.getDisplayMedia({
			video: true,
			audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
			// @ts-expect-error: Chrome-only hints; harmless elsewhere
			preferCurrentTab: false,
			selfBrowserSurface: "exclude",
		});
	} catch (e) {
		const name = e instanceof DOMException ? e.name : "";
		if (name === "NotAllowedError") throw new SystemAudioError("Screen sharing was cancelled or denied.", "not-allowed");
		if (name === "AbortError") throw new SystemAudioError("Screen sharing was aborted.", "aborted");
		throw new SystemAudioError(`Could not start screen sharing: ${e instanceof Error ? e.message : String(e)}`, "unknown");
	}
	if (!stream.getAudioTracks().length) {
		stopStream(stream);
		throw new SystemAudioError(
			"No audio track was shared. In the share dialog, pick a browser tab or screen and enable “Share audio” (Chrome/Edge on desktop). Otherwise use the microphone or an audio file.",
			"no-audio-track",
		);
	}
	try {
		const graph = await StreamAudioGraph.create(stream, onChunk);
		let closed = false;
		return {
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
		throw new SystemAudioError(`Could not process system audio: ${e instanceof Error ? e.message : String(e)}`, "unknown");
	}
}

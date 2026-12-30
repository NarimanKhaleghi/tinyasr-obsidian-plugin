/**
 * System / tab / screen audio (best effort, Web APIs only).
 *
 * `getDisplayMedia()` with `audio: true` is not supported uniformly: the user may have to tick "Share audio",
 * some platforms never deliver an audio track, and many mobile WebViews do not offer it at all. This adapter
 * checks for a real audio track after the user picks a source and releases everything immediately when there is
 * none, with a message that points to the microphone, a loopback input, or a file.
 *
 * No Node or Electron APIs are used. Automatic whole-system capture is not provided by this plugin; use a
 * loopback/monitor audio input when the host exposes one.
 */
import { StreamAudioGraph, stopStream } from "@/capture/audio-graph";
import { MicrophoneError, openMicrophone } from "@/capture/microphone-capture";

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

/**
 * Captures system playback through a loopback / monitor input device (PipeWire/PulseAudio monitor, ALSA "Stereo Mix",
 * Windows "Stereo Mix", virtual cables). Unlike getDisplayMedia this needs no share dialog and captures every
 * application, including Obsidian itself, when the host exposes such an input.
 */
export async function openSystemAudioFromDevice(deviceId: string, onChunk: (block: Float32Array) => void): Promise<SystemAudioHandle> {
	try {
		const handle = await openMicrophone({ raw: true, deviceId }, onChunk);
		return { sampleRate: handle.sampleRate, close: handle.close };
	} catch (e) {
		if (e instanceof MicrophoneError) {
			const code = e.code === "not-allowed" ? "not-allowed" : e.code === "not-supported" ? "not-supported" : e.code === "aborted" ? "aborted" : "unknown";
			throw new SystemAudioError(`Could not open the system audio input: ${e.message}`, code);
		}
		throw new SystemAudioError(`Could not open the system audio input: ${e instanceof Error ? e.message : String(e)}`, "unknown");
	}
}

/**
 * Screen / tab audio route: asks the host for a display stream with an audio track. The exact options available
 * (tab audio, full-screen "Share audio") depend on the browser/host version and OS; if no audio track comes back we
 * release the stream immediately and report it instead of recording silence.
 */
export async function openSystemAudio(onChunk: (block: Float32Array) => void): Promise<SystemAudioHandle> {
	const md = navigator.mediaDevices;
	if (!md || typeof md.getDisplayMedia !== "function") {
		throw new SystemAudioError("System audio capture is not available on this device. Use the microphone, a loopback audio input, or an audio file instead.", "not-supported");
	}
	let stream: MediaStream;
	try {
		stream = await md.getDisplayMedia({
			video: true,
			audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
			// Chrome/Electron hints; harmless elsewhere
			// @ts-expect-error: Chrome-only hint
			preferCurrentTab: false,
			selfBrowserSurface: "exclude",
			surfaceSwitching: "include",
			monitorTypeSurfaces: "include",
			systemAudio: "include",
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
			"No audio track was shared. In the share dialog, pick a browser tab or screen and enable “Share audio” where the host offers it. If your host does not offer audio in the share dialog, choose a loopback/monitor input under Settings → TinyASR → Input → System audio input (for example “Monitor of …” on Linux/PipeWire), or transcribe an audio/video file instead.",
			"no-audio-track",
		);
	}
	try {
		const graph = await StreamAudioGraph.create(stream, onChunk);
		// The video track is not used; stopping it releases the screen capture while keeping the audio track alive.
		stream.getVideoTracks().forEach(t => t.stop());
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

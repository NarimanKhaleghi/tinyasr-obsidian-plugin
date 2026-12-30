/**
 * System / tab / screen audio (spec §4.2, §5.4, FR-AUD-011) — EXPERIMENTAL and best effort.
 *
 * `getDisplayMedia()` with `audio: true` is not supported uniformly: the user may have to tick "Share audio", some
 * platforms never deliver an audio track, and Obsidian's mobile WebViews do not offer it at all. This adapter
 * therefore checks for a REAL audio track after the user picks a source and releases everything immediately when
 * there is none, with a message that points to the microphone and file paths.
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

interface ElectronDisplayHandler {
	(request: unknown, callback: (info: { audio?: "loopback"; video?: unknown }) => void): void;
}
interface ElectronRemoteSession {
	setDisplayMediaRequestHandler?: (handler: ElectronDisplayHandler | null, opts?: { useSystemPicker?: boolean }) => void;
}
interface ElectronRemoteLike {
	session?: { defaultSession?: ElectronRemoteSession };
}

/**
 * Obsidian desktop runs in Electron, and Electron can hand out a loopback audio stream for the whole system through
 * `session.setDisplayMediaRequestHandler({ audio: "loopback" })` + audio-only getDisplayMedia. That is the automatic
 * whole-system capture with no share dialog and no screen video. It is only reachable at runtime through the host's
 * Electron bridge, so it is entirely optional: on hosts without it (mobile, plain browser, future Electron changes)
 * `electronLoopbackAvailable()` is false and the normal share-dialog path is used. No Electron module is imported at
 * build time, so the plugin still bundles as a normal cross-platform Obsidian plugin.
 */
function electronRemote(): ElectronRemoteLike | null {
	try {
		const w = typeof window !== "undefined" ? (window as unknown as { require?: (id: string) => unknown }) : null;
		if (!w || typeof w.require !== "function") return null;
		const electron = w.require("electron") as { remote?: ElectronRemoteLike } | null | undefined;
		const remote = electron?.remote;
		return remote && typeof remote === "object" ? remote : null;
	} catch {
		return null;
	}
}

/** True on Obsidian desktop where the automatic Electron loopback route is available. */
export function electronLoopbackAvailable(): boolean {
	const remote = electronRemote();
	return !!remote?.session?.defaultSession && typeof remote.session.defaultSession.setDisplayMediaRequestHandler === "function" && systemAudioSupported();
}

async function tryOpenElectronLoopback(onChunk: (block: Float32Array) => void): Promise<SystemAudioHandle | null> {
	const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
	const sess = electronRemote()?.session?.defaultSession;
	if (!md || typeof md.getDisplayMedia !== "function" || !sess || typeof sess.setDisplayMediaRequestHandler !== "function") return null;
	try {
		sess.setDisplayMediaRequestHandler((_request, cb) => cb({ audio: "loopback" }), { useSystemPicker: false });
	} catch {
		return null;
	}
	let stream: MediaStream;
	try {
		stream = await Promise.race([
			md.getDisplayMedia({
				video: false,
				audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
				systemAudio: "include",
			} as DisplayMediaStreamOptions),
			new Promise<never>((_, rej) => setTimeout(() => rej(new Error("loopback timeout")), 5000)),
		]);
	} catch {
		// Not supported in this Electron/OS combination: remove our handler and let the dialog path run.
		try {
			sess.setDisplayMediaRequestHandler(null);
		} catch {
			/* ignore */
		}
		return null;
	}
	// The handler is only needed for the getDisplayMedia call itself; restoring it keeps other plugins' dialogs normal.
	try {
		sess.setDisplayMediaRequestHandler(null);
	} catch {
		/* ignore */
	}
	if (!stream.getAudioTracks().length) {
		stopStream(stream);
		return null;
	}
	try {
		const graph = await StreamAudioGraph.create(stream, onChunk);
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
	} catch {
		stopStream(stream);
		return null;
	}
}

/**
 * Captures system playback through a loopback / monitor input device (PulseAudio, PipeWire, ALSA "Stereo Mix",
 * Windows "Stereo Mix", virtual cables). Unlike getDisplayMedia this needs no share dialog and captures every
 * application, including Obsidian itself.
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
 * (tab audio, full-screen "Share audio") depend on the Electron/Chromium version and OS; if no audio track comes
 * back we release the stream immediately and say so instead of recording silence.
 */
export async function openSystemAudio(onChunk: (block: Float32Array) => void): Promise<SystemAudioHandle> {
	const md = navigator.mediaDevices;
	if (!md || typeof md.getDisplayMedia !== "function") {
		throw new SystemAudioError("System audio capture is not available on this device. Use the microphone or an audio file instead.", "not-supported");
	}
	// Preferred route on Obsidian desktop: automatic whole-system loopback, no share dialog, no screen capture.
	const loopback = await tryOpenElectronLoopback(onChunk);
	if (loopback) return loopback;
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
			"No audio track was shared. In the share dialog, pick a browser tab or screen and enable “Share audio” (Chrome/Edge on desktop). If your desktop does not offer audio in the share dialog, choose a loopback/monitor input under Settings → TinyASR → Input → System audio input (for example “Monitor of …” on Linux/PipeWire).",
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

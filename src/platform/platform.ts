/**
 * Runtime capability detection. Nothing here assumes that an API available in desktop Chrome exists in Obsidian's
 * mobile WebView; every capability is probed, and the UI only offers what the probe confirmed (spec §4.1, §4.2).
 */
import { Platform } from "obsidian";

export interface PlatformCapabilities {
	isMobile: boolean;
	isDesktop: boolean;
	isIos: boolean;
	isAndroid: boolean;
	/** getUserMedia exists (a microphone can be requested). */
	microphone: boolean;
	/** getDisplayMedia exists; system-audio capture is still best effort even when true. */
	displayMedia: boolean;
	/** AudioWorklet (preferred mic path); ScriptProcessorNode is the fallback. */
	audioWorklet: boolean;
	/** WebAssembly with SIMD128 (what the pinned TinyASR build needs). */
	wasmSimd: boolean;
	/** WebAssembly relaxed SIMD (the faster build). */
	wasmRelaxedSimd: boolean;
	/** IndexedDB (the model cache); the plugin refuses to work without it. */
	indexedDb: boolean;
	/** crypto.subtle (fast SHA-256); a pure-JS fallback exists otherwise. */
	subtleCrypto: boolean;
	/** AudioContext.decodeAudioData (for MP3/M4A/OGG/WebM files). */
	decodeAudioData: boolean;
	/** DecompressionStream("gzip") — the model files are gzipped. */
	gzip: boolean;
	/** A Worker can be constructed (the engine host tries Blob workers and falls back inline). */
	worker: boolean;
	/** SharedArrayBuffer + cross-origin isolation (NOT required; recorded for the support matrix). */
	sharedArrayBuffer: boolean;
}

export function detectCapabilities(): PlatformCapabilities {
	const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
	const hasSimd = probeWasm([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 127, 3, 2, 1, 0, 10, 6, 1, 4, 0, 65, 0, 11]);
	// a module using an i8x16.relaxed_swizzle opcode (0xfd 0x102) — only valid with relaxed SIMD
	const hasRelaxed = probeWasm([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 128, 128, 3, 2, 1, 0, 10, 11, 1, 9, 0, 65, 0, 253, 130, 2, 65, 0, 253, 130, 2, 11]);
	return {
		isMobile: Platform.isMobile,
		isDesktop: !Platform.isMobile,
		isIos: Platform.isIosApp,
		isAndroid: Platform.isAndroidApp,
		microphone: !!md && typeof md.getUserMedia === "function",
		displayMedia: !!md && typeof md.getDisplayMedia === "function" && !Platform.isMobile,
		audioWorklet: hasAudioWorklet(),
		wasmSimd: hasSimd,
		wasmRelaxedSimd: hasRelaxed,
		indexedDb: typeof indexedDB !== "undefined",
		subtleCrypto: hasSubtleCrypto(),
		decodeAudioData: hasDecodeAudioData(),
		gzip: typeof DecompressionStream !== "undefined",
		worker: typeof Worker === "function" && typeof Blob === "function" && typeof URL.createObjectURL === "function",
		sharedArrayBuffer: typeof SharedArrayBuffer === "function" && (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true,
	};
}

function probeWasm(bytes: number[]): boolean {
	try {
		return WebAssembly.validate(new Uint8Array(bytes));
	} catch {
		return false;
	}
}

/**
 * Web IDL attributes such as `AudioContext.prototype.audioWorklet` are accessor properties: reading them on the
 * prototype itself (instead of an instance) throws "Illegal invocation" in Chromium. Probe with `in`, never by
 * touching the getter.
 */
function hasAudioWorklet(): boolean {
	try {
		return typeof AudioWorkletNode === "function" && typeof AudioContext !== "undefined" && "audioWorklet" in AudioContext.prototype;
	} catch {
		return false;
	}
}

function hasSubtleCrypto(): boolean {
	try {
		return typeof crypto !== "undefined" && !!crypto.subtle && typeof crypto.subtle.digest === "function";
	} catch {
		return false;
	}
}

function hasDecodeAudioData(): boolean {
	try {
		return typeof AudioContext !== "undefined" && typeof AudioContext.prototype.decodeAudioData === "function";
	} catch {
		return false;
	}
}

/** A one-line description for logs and the diagnostics section of the settings. */
export function describePlatform(c: PlatformCapabilities): string {
	const os = c.isIos ? "iOS" : c.isAndroid ? "Android" : c.isMobile ? "mobile" : "desktop";
	return `${os}; mic=${c.microphone} sysAudio=${c.displayMedia} worklet=${c.audioWorklet} simd=${c.wasmSimd} relaxed=${c.wasmRelaxedSimd} idb=${c.indexedDb} gzip=${c.gzip} worker=${c.worker} sab=${c.sharedArrayBuffer}`;
}

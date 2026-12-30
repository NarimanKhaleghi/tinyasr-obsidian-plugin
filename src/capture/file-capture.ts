/**
 * Audio files (spec FR-AUD-002/003/006, §10.2): bytes from a vault file or a file picker → mono 16 kHz float32.
 *
 * WAV/PCM is parsed here (no codec involved). Every other container (MP3, M4A/AAC, OGG/Opus, WebM/Opus) is decoded
 * by the host's `decodeAudioData`, which decodes the whole file into memory; `maxMinutes` bounds that (the
 * default, 120 minutes of mono, is about 460 MB of float32 at 16 kHz; the browser's own decoded copy is larger
 * and freed before the engine sees anything). Whether a given format decodes depends on the WebView — the
 * error message says so instead of promising support.
 */
import { resampleAudio } from "@/audio/resampler";
import { downmixPlanarToMono, sanitizeSamples } from "@/audio/sanitize";
import { isWav, readWav, UnsupportedWavError } from "@/audio/wav";

export class FileDecodeError extends Error {
	constructor(message: string, readonly code: "unsupported" | "too-long" | "empty" | "decode" | "wav") {
		super(message);
		this.name = "FileDecodeError";
	}
}

export interface DecodedAudio {
	samples: Float32Array;
	sampleRate: number;
	durationSeconds: number;
	/** "wav" or "decoded" (through the host's decoder). */
	path: "wav" | "decoded";
	/** Whether the source file was a video container whose audio track was extracted by the decoder. */
	kind: "audio" | "video";
}

export const AUDIO_FILE_EXTENSIONS = ["wav", "mp3", "m4a", "aac", "ogg", "opus", "webm", "flac"];
/**
 * Video containers we route through the host decoder. Chromium/Electron (FFmpeg) decodes the audio track directly
 * from MP4/MOV/MKV/WebM/3GP without a separate ffmpeg binary; formats it cannot demux (typically AVI/MPEG/WMV)
 * fail with a clear message instead of pretending to work.
 */
export const VIDEO_FILE_EXTENSIONS = ["mp4", "m4v", "mov", "mkv", "webm", "ogv", "3gp", "3g2", "ts", "mts", "m2ts", "avi", "mpg", "mpeg", "wmv", "flv"];
export const MEDIA_FILE_EXTENSIONS = [...AUDIO_FILE_EXTENSIONS, ...VIDEO_FILE_EXTENSIONS];

export function fileExtension(name: string): string {
	const m = /\.([a-z0-9]+)$/i.exec(name);
	return m ? m[1]!.toLowerCase() : "";
}

export function isVideoFile(name: string): boolean {
	return VIDEO_FILE_EXTENSIONS.includes(fileExtension(name));
}

export async function decodeAudioFile(bytes: ArrayBuffer, name: string, maxMinutes: number): Promise<DecodedAudio> {
	if (bytes.byteLength < 12) throw new FileDecodeError(`"${name}" is empty or too short to be an audio or video file.`, "empty");
	const head = new Uint8Array(bytes, 0, 12);
	if (isWav(head)) {
		let wav;
		try {
			wav = readWav(bytes);
		} catch (e) {
			throw new FileDecodeError(e instanceof UnsupportedWavError ? `"${name}": ${e.message}` : `"${name}" could not be read as WAV.`, "wav");
		}
		return finish(wav.samples, wav.channels, wav.sampleRate, maxMinutes, "wav", "audio");
	}
	const ext = fileExtension(name);
	const video = VIDEO_FILE_EXTENSIONS.includes(ext);
	if (ext && !MEDIA_FILE_EXTENSIONS.includes(ext)) {
		throw new FileDecodeError(`"${name}" does not look like an audio or video file (.${ext}). Try MP3, M4A, WAV, MP4, MOV, MKV or WebM.`, "unsupported");
	}
	if (typeof AudioContext === "undefined") throw new FileDecodeError("This device has no audio decoder; WAV files still work.", "unsupported");
	const ctx = new AudioContext();
	try {
		let decoded: AudioBuffer;
		try {
			decoded = await ctx.decodeAudioData(bytes.slice(0));
		} catch {
			throw new FileDecodeError(
				video
					? `"${name}" could not be decoded by this device's media decoder. MP4, MOV, MKV, WebM and 3GP audio tracks work in Obsidian; AVI, MPEG and WMV are not supported — convert the video to MP4 or MKV first.`
					: `"${name}" could not be decoded by this device's audio decoder. The format may be unsupported here; WAV files work everywhere.`,
				"decode",
			);
		}
		const channels: Float32Array[] = [];
		for (let c = 0; c < decoded.numberOfChannels; c++) channels.push(decoded.getChannelData(c));
		const mono = downmixPlanarToMono(channels);
		return finish(mono, 1, decoded.sampleRate, maxMinutes, "decoded", video ? "video" : "audio");
	} finally {
		ctx.close().catch(() => undefined);
	}
}

function finish(samples: Float32Array, channels: number, sampleRate: number, maxMinutes: number, path: "wav" | "decoded", kind: "audio" | "video"): DecodedAudio {
	const frames = channels > 1 ? samples.length / channels : samples.length;
	const seconds = frames / sampleRate;
	if (seconds > maxMinutes * 60) {
		throw new FileDecodeError(`"${seconds.toFixed(0)} s" is longer than the ${maxMinutes}-minute limit (Settings → Advanced). Split the file or raise the limit.`, "too-long");
	}
	const mono = channels > 1 ? interleavedToMono(samples, channels) : samples;
	const resampled = resampleAudio(mono, sampleRate);
	return { samples: sanitizeSamples(resampled), sampleRate: 16000, durationSeconds: resampled.length / 16000, path, kind };
}

function interleavedToMono(interleaved: Float32Array, channels: number): Float32Array {
	const frames = Math.floor(interleaved.length / channels);
	const out = new Float32Array(frames);
	for (let i = 0; i < frames; i++) {
		let sum = 0;
		const base = i * channels;
		for (let c = 0; c < channels; c++) sum += interleaved[base + c] ?? 0;
		out[i] = sum / channels;
	}
	return out;
}

/** Lets the user pick an audio or video file with the system dialog (not available in every host; the vault is the other path). */
export function pickSystemFile(): Promise<{ name: string; bytes: ArrayBuffer } | null> {
	return new Promise((resolve, reject) => {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = MEDIA_FILE_EXTENSIONS.map(e => `.${e}`).join(",") + ",audio/*,video/*";
		input.style.display = "none";
		let settled = false;
		input.addEventListener("change", async () => {
			const f = input.files?.[0];
			if (!f) { if (!settled) { settled = true; resolve(null); } return; }
			try {
				resolve({ name: f.name, bytes: await f.arrayBuffer() });
			} catch (e) {
				reject(e);
			} finally {
				input.remove();
			}
		});
		// no reliable "cancel" event; resolve null if the window regains focus with no selection shortly after
		window.addEventListener("focus", () => setTimeout(() => { if (!settled && !input.files?.length) { settled = true; resolve(null); input.remove(); } }, 1000), { once: true });
		document.body.appendChild(input);
		input.click();
	});
}

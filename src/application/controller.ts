/**
 * DictationController — the application layer between Obsidian's UI and the engine (spec §8.3 B).
 *
 * State machine: idle → preparing → recording → finalizing → preview → idle, and idle → transcribing → preview.
 * It owns exactly one capture, one engine session and one transcript reducer at a time, tracks the note and
 * cursor the user started in, applies backpressure (a bounded queue of audio, never unbounded), and keeps the
 * text committed so far when anything fails. The UI observes it through `subscribe`.
 */
import { Notice } from "obsidian";
import type { EditorPosition, TFile } from "obsidian";
import { LinearResampler } from "@/audio/resampler";
import { decodeAudioFile, FileDecodeError } from "@/capture/file-capture";
import { MicrophoneError, openMicrophone } from "@/capture/microphone-capture";
import { openSystemAudio, openSystemAudioFromDevice, SystemAudioError, systemAudioSupported } from "@/capture/system-audio-capture";
import { TranscriptReducer } from "@/engine/transcript-reducer";
import { choosePack, contextBiasFromSettings } from "@/settings/settings";
import { lidCandidates, mapLidToAsr, normalizeAsrCode } from "@/models/catalog";
import type { DecodedAudio } from "@/capture/file-capture";
import type { TinyAsrEvent, Word } from "@/types/engine";
import type { ContextBias } from "@/engine/engine-core";
import type { EngineHost } from "@/worker/worker-client";
import type { InstallProgress, ModelManager } from "@/models/model-manager";
import type { TinyAsrSettings } from "@/settings/settings";

export type DictationState = "idle" | "preparing" | "recording" | "finalizing" | "transcribing" | "preview";
export type AudioSource = "microphone" | "system" | "file";

export interface DictationTarget {
	file: TFile | null;
	path: string | null;
	cursor: EditorPosition | null;
}

export interface ControllerSnapshot {
	state: DictationState;
	source: AudioSource | null;
	/** seconds captured so far (live) */
	elapsed: number;
	/** live transcript */
	text: string;
	partial: string;
	language: string | null;
	languageDetected: boolean;
	/** 0..1 (file) */
	progress: number | null;
	/** install progress message while preparing */
	status: string | null;
	/** chunks dropped because the engine fell behind (live) */
	dropped: number;
	error: string | null;
}

export interface ControllerHooks {
	settings(): TinyAsrSettings;
	host(): EngineHost | null;
	models(): ModelManager;
	/** Called before a model is downloaded so the UI can show progress and the user can cancel. */
	onInstallProgress(p: InstallProgress): void;
	/** Aborts the current download when the user cancels the progress dialog. */
	installSignal(): AbortSignal | undefined;
	/** A download was aborted by the user; thrown from the controller path. */
	onInstallCancelled?(): void;
	/** Where a new recording starts: the active note and cursor. */
	captureTarget(): DictationTarget;
	/** Writes a WAV into the vault when the user opted in; returns the path. */
	saveRecording?(samples: Float32Array): Promise<string | null>;
}

const PENDING_LIMIT = 50; // 40 ms chunks: 2 s of audio waiting for the engine at most
const LID_FIRST_SECONDS = 6;
const LID_RETRY_SECONDS = 3;
const LID_MAX_SECONDS = 20;

export class DictationController {
	private hooks: ControllerHooks;
	private listeners = new Set<(s: ControllerSnapshot) => void>();
	private reducer = new TranscriptReducer();
	state: DictationState = "idle";
	source: AudioSource | null = null;
	target: DictationTarget = { file: null, path: null, cursor: null };
	private resampler: LinearResampler | null = null;
	private closeCapture: (() => void) | null = null;
	private startedAt = 0;
	private capturedSeconds = 0;
	private pending = 0;
	private dropped = 0;
	private status: string | null = null;
	private error: string | null = null;
	private progress: number | null = null;
	language: string | null = null;
	languageDetected = false;
	private sessionOpen = false;
	private cancelling = false;
	private lidBuffer: Float32Array[] = [];
	private lidBufferSeconds = 0;
	private lidTimer: number | null = null;
	private recording: Float32Array[] = [];
	private workQueue: Promise<void> = Promise.resolve();

	constructor(hooks: ControllerHooks) {
		this.hooks = hooks;
	}

	subscribe(fn: (s: ControllerSnapshot) => void): () => void {
		this.listeners.add(fn);
		fn(this.snapshot());
		return () => this.listeners.delete(fn);
	}

	snapshot(): ControllerSnapshot {
		const s = this.reducer.snapshot();
		return {
			state: this.state,
			source: this.source,
			elapsed: this.capturedSeconds,
			text: s.text,
			partial: s.textWithPartial === s.text ? "" : s.textWithPartial.slice(s.text.length).trim(),
			language: this.language,
			languageDetected: this.languageDetected,
			progress: this.progress,
			status: this.status,
			dropped: this.dropped,
			error: this.error,
		};
	}

	/** The final text of the last run (set when state becomes "preview"). */
	get transcriptText(): string {
		return this.reducer.snapshot().textWithPartial;
	}

	get isBusy(): boolean {
		return this.state !== "idle" && this.state !== "preview";
	}

	private emit(): void {
		const s = this.snapshot();
		for (const l of this.listeners) l(s);
	}

	private setState(state: DictationState): void {
		this.state = state;
		this.emit();
	}

	private fail(message: string): void {
		this.error = message;
		new Notice(`TinyASR: ${message}`, 8000);
		this.teardownCapture();
		this.setState("idle");
	}

	// ------------------------------------------------------------------ live capture

	async startMicrophone(source: "microphone" | "system" = "microphone"): Promise<void> {
		if (this.isBusy) {
			new Notice("TinyASR is already busy.");
			return;
		}
		const settings = this.hooks.settings();
		if (source === "system" && !settings.systemAudioDeviceId && !systemAudioSupported()) {
			new Notice("System audio capture is not available on this device. Use the microphone or an audio file.");
			return;
		}
		this.reset();
		this.target = this.hooks.captureTarget();
		this.source = source;
		this.setState("preparing");
		if (!this.hooks.host()) {
			this.fail("The speech engine is not ready. Open Settings → TinyASR and restart the engine, then try again.");
			return;
		}
		try {
			if (settings.languageMode === "manual") {
				await this.ensureLanguage(settings.languageCode);
			} else {
				await this.hooks.models().ensureLid(p => this.hooks.onInstallProgress(p), this.hooks.installSignal());
			}
			this.status = null;
			this.openCapture(source, settings);
		} catch (e) {
			this.fail(e instanceof Error ? e.message : String(e));
		}
	}

	private openCapture(source: "microphone" | "system", settings: TinyAsrSettings): void {
		const settings_ = settings;
		const onChunk = (block: Float32Array) => this.onDeviceChunk(block);
		const start =
			source === "microphone"
				? openMicrophone({ raw: settings_.micProcessing === "raw", deviceId: settings_.microphoneDeviceId || null }, onChunk)
				: settings_.systemAudioDeviceId
					? openSystemAudioFromDevice(settings_.systemAudioDeviceId, onChunk)
					: openSystemAudio(onChunk);
		start
			.then(handle => {
				// The user may have cancelled while permission/model download was still in flight.
				if (this.state !== "preparing") {
					handle.close();
					return;
				}
				this.closeCapture = handle.close;
				this.resampler = new LinearResampler(handle.sampleRate);
				this.startedAt = Date.now();
				this.setState("recording");
				if (settings_.languageMode === "auto") this.scheduleLid(LID_FIRST_SECONDS);
			})
			.catch((e: unknown) => {
				if (this.state !== "preparing") return;
				const msg =
					e instanceof MicrophoneError || e instanceof SystemAudioError
						? e.message
						: `Could not start recording: ${e instanceof Error ? e.message : String(e)}`;
				this.fail(msg);
			});
	}

	private onDeviceChunk(block: Float32Array): void {
		if (!this.resampler || this.state !== "recording") return;
		const pcm = this.resampler.push(block);
		if (pcm.length === 0) return;
		this.capturedSeconds += pcm.length / 16000;
		if (this.hooks.settings().keepRecordingsInVault) this.recording.push(pcm);
		if (this.sessionOpen) {
			this.pushToEngine(pcm);
		} else if (this.hooks.settings().languageMode === "auto" && this.state === "recording") {
			// buffering until the language is known
			this.lidBuffer.push(pcm);
			this.lidBufferSeconds += pcm.length / 16000;
		}
		this.emit();
	}

	/** Bounded queue: never more than PENDING_LIMIT chunks waiting; the oldest are dropped and counted. */
	private pushToEngine(pcm: Float32Array): void {
		if (this.pending >= PENDING_LIMIT) {
			this.dropped++;
			return;
		}
		this.pending++;
		const buf = pcm.buffer.slice(0) as ArrayBuffer;
		this.workQueue = this.workQueue.then(async () => {
			const host = this.hooks.host();
			if (!host) return;
			try {
				const res = await host.request({ type: "SESSION_PUSH", samples: buf });
				if (!this.cancelling) this.applyEvents(res.events);
			} catch (e) {
				this.fail(`Recognition stopped: ${e instanceof Error ? e.message : String(e)}`);
			} finally {
				this.pending--;
				this.emit();
			}
		});
	}

	private applyEvents(events: TinyAsrEvent[]): void {
		this.reducer.apply(events);
		this.emit();
	}

	// ------------------------------------------------------------------ automatic language detection

	private scheduleLid(delaySeconds: number): void {
		if (this.lidTimer !== null) window.clearTimeout(this.lidTimer);
		this.lidTimer = window.setTimeout(() => void this.runLid(), delaySeconds * 1000);
	}

	private async runLid(): Promise<void> {
		this.lidTimer = null;
		if (this.state !== "recording" || this.sessionOpen) return;
		const settings = this.hooks.settings();
		const host = this.hooks.host();
		const models = this.hooks.models();
		if (!host || !models.lidReady) return;
		const buffered = concat(this.lidBuffer);
		if (buffered.length < 16000 * 2) {
			if (this.lidBufferSeconds + this.capturedSeconds < LID_MAX_SECONDS * 2) this.scheduleLid(LID_RETRY_SECONDS);
			else await this.startSessionWith(settings.fallbackLanguageCode, false, "No speech detected yet; using the fallback language.");
			return;
		}
		const installed = (await models.listInstalled()).filter(a => a.id.startsWith("pack:")).map(a => a.id.slice(5));
		const candidates = lidCandidates(installed.length ? installed : this.fallbackPackList(settings), settings.preferredVariants);
		this.status = "Detecting language…";
		this.emit();
		let detected: { language: string | null; p: number } | null = null;
		try {
			detected = await host.request({ type: "LID_DETECT", samples: buffered.buffer.slice(0) as ArrayBuffer, candidates });
		} catch (e) {
			this.status = null;
			await this.startSessionWith(settings.fallbackLanguageCode, false, `Language detection failed (${e instanceof Error ? e.message : String(e)}); using the fallback language.`);
			return;
		}
		this.status = null;
		const code = detected?.language ?? null;
		const p = detected?.p ?? 0;
		if (code && p >= settings.lidConfidenceThreshold) {
			const asr = mapLidToAsr(code, installed.length ? installed : this.fallbackPackList(settings), settings.preferredVariants);
			if (asr) {
				await this.startSessionWith(asr, true, null);
				return;
			}
		}
		const reason =
			code && p < settings.lidConfidenceThreshold
				? `Detected "${code}" with low confidence (${Math.round(p * 100)}%); using the fallback language.`
				: code
					? `"${code}" is spoken but no installed model can transcribe it; using the fallback language.`
					: "No speech detected yet; using the fallback language.";
		await this.startSessionWith(settings.fallbackLanguageCode, false, reason);
	}

	private fallbackPackList(settings: TinyAsrSettings): string[] {
		const pack = choosePack(settings, settings.fallbackLanguageCode);
		return pack ? [pack] : [];
	}

	private async ensureLanguage(code: string): Promise<void> {
		const settings = this.hooks.settings();
		const host = this.hooks.host();
		if (!host) throw new Error("The speech engine is not ready. Open Settings → TinyASR and check the diagnostics.");
		const packId = choosePack(settings, code);
		if (!packId) throw new Error(`"${code}" is not a language the catalog offers.`);
		if (settings.paragraphs) await this.hooks.models().ensureParagraphModel(p => this.hooks.onInstallProgress(p));
		await this.hooks.models().ensurePack(packId, p => this.hooks.onInstallProgress(p), this.hooks.installSignal());
		const lang = await host.request({ type: "SESSION_START", modelId: packId, languageCode: normalizeAsrCode(code) ?? code, beam: settings.beam });
		this.sessionOpen = true;
		this.language = lang.language;
		this.languageDetected = false;
		const bias = contextBiasFromSettings(settings, this.target.path ? this.target.file?.basename ?? null : null);
		if (bias.title || bias.description) await host.request({ type: "SESSION_SET_CONTEXT", title: bias.title ?? null, description: bias.description ?? null, caption: bias.caption ?? null, score: bias.score ?? 0 });
		this.emit();
	}

	private async startSessionWith(code: string, detected: boolean, notice: string | null): Promise<void> {
		if (this.state !== "recording") return;
		if (notice) new Notice(`TinyASR: ${notice}`, 6000);
		try {
			await this.ensureLanguage(code);
		} catch (e) {
			this.fail(`Could not start recognition: ${e instanceof Error ? e.message : String(e)}`);
			return;
		}
		this.languageDetected = detected;
		const buffered = concat(this.lidBuffer);
		this.lidBuffer = [];
		if (buffered.length) this.pushToEngine(buffered);
	}

	// ------------------------------------------------------------------ stop / cancel

	async stop(): Promise<void> {
		if (this.state !== "recording" && this.state !== "preparing") return;
		this.cancelling = false;
		if (this.lidTimer !== null) window.clearTimeout(this.lidTimer);
		this.lidTimer = null;
		this.teardownCapture();
		this.setState("finalizing");
		await this.workQueue;
		const host = this.hooks.host();
		if (host && this.sessionOpen) {
			try {
				const res = await host.request({ type: "SESSION_FINISH" });
				if (!this.cancelling) this.applyEvents(res.events);
			} catch (e) {
				this.error = `The final pass failed: ${e instanceof Error ? e.message : String(e)}`;
			}
			this.sessionOpen = false;
		}
		await this.saveRecordingIfWanted();
		this.setState("preview");
	}

	async cancel(): Promise<void> {
		if (this.state === "idle") return;
		this.cancelling = true;
		if (this.lidTimer !== null) window.clearTimeout(this.lidTimer);
		this.lidTimer = null;
		this.teardownCapture();
		const host = this.hooks.host();
		if (host && this.sessionOpen) {
			await host.request({ type: "SESSION_CANCEL" }).catch(() => undefined);
		}
		this.sessionOpen = false;
		await this.workQueue.catch(() => undefined);
		this.lidBuffer = [];
		this.recording = [];
		this.reducer.reset();
		this.setState("idle");
	}

	dismissPreview(): void {
		if (this.state === "preview") this.reset();
	}

	/** Discards the transcript and returns to idle. */
	reset(): void {
		this.teardownCapture();
		this.reducer.reset();
		this.lidBuffer = [];
		this.recording = [];
		this.capturedSeconds = 0;
		this.pending = 0;
		this.dropped = 0;
		this.status = null;
		this.error = null;
		this.progress = null;
		this.language = null;
		this.languageDetected = false;
		this.sessionOpen = false;
		this.cancelling = false;
		this.source = null;
		this.setState("idle");
	}

	private teardownCapture(): void {
		this.closeCapture?.();
		this.closeCapture = null;
		this.resampler = null;
	}

	private async saveRecordingIfWanted(): Promise<void> {
		if (!this.hooks.saveRecording || !this.hooks.settings().keepRecordingsInVault || this.recording.length === 0) return;
		const samples = concat(this.recording);
		this.recording = [];
		try {
			const path = await this.hooks.saveRecording(samples);
			if (path) new Notice(`Recording saved to ${path}`);
		} catch (e) {
			new Notice(`Could not save the recording: ${e instanceof Error ? e.message : String(e)}`);
		}
	}

	// ------------------------------------------------------------------ files

	async transcribeBytes(bytes: ArrayBuffer, name: string): Promise<void> {
		if (this.isBusy) {
			new Notice("TinyASR is already busy.");
			return;
		}
		this.reset();
		this.source = "file";
		this.target = this.hooks.captureTarget();
		this.setState("transcribing");
		this.progress = 0;
		try {
			const decoded = await decodeAudioFile(bytes, name, this.hooks.settings().maxFileMinutes);
			await this.runFile(decoded);
		} catch (e) {
			this.progress = null;
			this.fail(e instanceof FileDecodeError ? e.message : `Could not transcribe: ${e instanceof Error ? e.message : String(e)}`);
		}
	}

	private async runFile(decoded: DecodedAudio): Promise<void> {
		const settings = this.hooks.settings();
		const host = this.hooks.host();
		const models = this.hooks.models();
		if (!host) throw new Error("The speech engine is not ready.");
		let language = normalizeAsrCode(settings.languageCode) ?? settings.languageCode;
		let detected = false;
		if (settings.languageMode === "auto") {
			await models.ensureLid(p => this.hooks.onInstallProgress(p), this.hooks.installSignal());
			const installed = (await models.listInstalled()).filter(a => a.id.startsWith("pack:")).map(a => a.id.slice(5));
				const candidates = lidCandidates(installed.length ? installed : this.fallbackPackList(settings), settings.preferredVariants);
			const head = decoded.samples.subarray(0, 16000 * 30);
			const r = await host.request({ type: "LID_DETECT", samples: head.buffer.slice(head.byteOffset, head.byteOffset + head.byteLength) as ArrayBuffer, candidates });
			const asr = r.language && r.p >= settings.lidConfidenceThreshold ? mapLidToAsr(r.language, installed.length ? installed : this.fallbackPackList(settings), settings.preferredVariants) : null;
			if (asr) {
				language = asr;
				detected = true;
			} else if (r.language) {
				new Notice(`TinyASR: detected "${r.language}" with low confidence (${Math.round(r.p * 100)}%); using the fallback language.`, 6000);
			}
		}
		const packId = choosePack(settings, language);
		if (!packId) throw new Error(`"${language}" is not a language the catalog offers.`);
		if (settings.paragraphs) await models.ensureParagraphModel(p => this.hooks.onInstallProgress(p));
		await models.ensurePack(packId, p => this.hooks.onInstallProgress(p), this.hooks.installSignal());
		await host.request({ type: "FILE_START", modelId: packId, languageCode: language, beam: settings.beam });
		const bias = contextBiasFromSettings(settings, this.target.file?.basename ?? null);
		if (bias.title || bias.description) await host.request({ type: "SESSION_SET_CONTEXT", title: bias.title ?? null, description: bias.description ?? null, caption: null, score: bias.score ?? 0 });
		const words: Word[] = [];
		const CHUNK = 16000 * 5;
		try {
			for (let off = 0; off < decoded.samples.length; off += CHUNK) {
				if (this.cancelling) break;
				const block = decoded.samples.subarray(off, Math.min(off + CHUNK, decoded.samples.length));
				const res = await host.request({ type: "FILE_PUSH", samples: block.buffer.slice(block.byteOffset, block.byteOffset + block.byteLength) as ArrayBuffer });
				words.push(...res.pieces);
				this.progress = decoded.durationSeconds > 0 ? Math.min(1, res.position / decoded.durationSeconds) : 1;
				this.reducer.apply([{ type: "replace", words }]);
				this.emit();
			}
			if (!this.cancelling) {
				const res = await host.request({ type: "FILE_FINISH" });
				words.push(...res.pieces);
			}
		} finally {
			await host.request({ type: "FILE_CANCEL" }).catch(() => undefined);
		}
		this.reducer.apply([{ type: "replace", words }]);
		this.language = language;
		this.languageDetected = detected;
		this.progress = 1;
		this.setState("preview");
	}

	/** Plain text with optional timestamps (one line per segment, [mm:ss]). */
	transcriptWithTimestamps(): string {
		const words = (this.reducer.snapshot().paragraphs as Word[][]).flat();
		if (!this.hooks.settings().timestamps) return this.reducer.snapshot().textWithPartial;
		let out = "";
		let lastStart: number | null = null;
		for (const w of words) {
			if (w.text === "\n" || w.text === "\n\n") { out += "\n"; continue; }
			if (lastStart === null || w.start - lastStart >= 5) {
				if (out) out += "\n";
				out += `[${formatTime(w.start)}] `;
				lastStart = w.start;
			} else if (out && !out.endsWith(" ") && !out.endsWith("\n")) out += " ";
			out += w.text;
		}
		return out;
	}
}

function concat(parts: Float32Array[]): Float32Array {
	if (parts.length === 0) return new Float32Array(0);
	if (parts.length === 1) return parts[0]!;
	const total = parts.reduce((n, p) => n + p.length, 0);
	const out = new Float32Array(total);
	let off = 0;
	for (const p of parts) { out.set(p, off); off += p.length; }
	return out;
}

export function formatTime(seconds: number): string {
	const s = Math.max(0, Math.floor(seconds));
	return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export type { ContextBias, TinyAsrEvent };

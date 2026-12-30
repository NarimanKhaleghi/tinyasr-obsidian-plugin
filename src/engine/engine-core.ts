/**
 * EngineCore: the whole TinyASR surface the plugin uses, as one runtime-agnostic class.
 *
 * It owns the wasm instance, the loaded model packs, the tinylid model and at most ONE live session or file
 * transcription (the library's objects are not thread-safe per object; one owner, sequential calls). The
 * Worker entry (src/worker/engine-worker.ts) and the main-thread fallback both call this class, so the
 * transcription logic exists exactly once.
 *
 * Audio contract (include/tinyasr.h): mono float32, 16 kHz, values in [-1, 1]. The caller (audio pipeline) is
 * responsible for producing that; this class only moves bytes and JSON.
 */
import { encodeCString, instantiateTinyAsr, readCString, WasmUnsupportedError, type SimdMode, type TinyAsrWasm } from "./tinyasr-wasm";
import type { FilePiece, TinyAsrEvent, Word } from "@/types/engine";

export class EngineError extends Error {
	constructor(
		message: string,
		readonly code:
			| "WASM_UNSUPPORTED"
			| "MODEL_LOAD_FAILED"
			| "MODEL_NOT_LOADED"
			| "LANGUAGE_NOT_SUPPORTED"
			| "SESSION_FAILED"
			| "FILE_FAILED"
			| "LID_FAILED"
			| "BUSY"
			| "DISPOSED"
			| "INTERNAL" = "INTERNAL",
	) {
		super(message);
		this.name = "EngineError";
	}
}

export interface EngineModelInfo {
	readonly modelId: string;
	readonly languages: readonly string[];
	readonly chunkMs: number;
	readonly loadMs: number;
}

export interface ContextBias {
	title?: string | null;
	description?: string | null;
	caption?: string | null;
	score?: number;
}

export interface LidResult {
	language: string;
	p: number;
}

interface LoadedModel {
	pointer: number;
	languages: string[];
	chunkMs: number;
	loadMs: number;
}

const ERR_BUF = 512;
/** Words are allocated by the engine per file piece; 80 000 samples (5 s) per push matches the upstream demo. */
export const FILE_PUSH_SAMPLES = 80_000;

export class EngineCore {
	private readonly wasm: TinyAsrWasm;
	readonly simdMode: SimdMode;
	readonly abiVersion: number;
	private readonly models = new Map<string, LoadedModel>();
	private vadPointer = 0;
	private vadLength = 0;
	private paraPointer = 0;
	private paraLength = 0;
	private lidPointer = 0;
	private lidLanguages: string[] = [];
	private session = 0;
	private sessionModelId: string | null = null;
	private file = 0;
	private fileModelId: string | null = null;
	private disposed = false;

	private constructor(wasm: TinyAsrWasm, mode: SimdMode) {
		this.wasm = wasm;
		this.simdMode = mode;
		this.abiVersion = wasm.tinyasr_version();
	}

	/** Instantiates wasm (relaxed → plain) and checks the ABI the adapter was written for. */
	static async create(candidates: Array<{ bytes: ArrayBuffer; mode: SimdMode }>, expectedAbi = 10): Promise<EngineCore> {
		try {
			const { wasm, mode } = await instantiateTinyAsr(candidates);
			const core = new EngineCore(wasm, mode);
			if (core.abiVersion !== expectedAbi) {
				core.dispose();
				throw new EngineError(`TinyASR ABI ${core.abiVersion} is not supported by this plugin build (expected ${expectedAbi})`, "WASM_UNSUPPORTED");
			}
			return core;
		} catch (e) {
			if (e instanceof EngineError) throw e;
			const msg = e instanceof WasmUnsupportedError ? e.message : e instanceof Error ? e.message : String(e);
			throw new EngineError(msg, "WASM_UNSUPPORTED");
		}
	}

	get isDisposed(): boolean {
		return this.disposed;
	}

	get hasSession(): boolean {
		return this.session !== 0;
	}

	get hasFile(): boolean {
		return this.file !== 0;
	}

	get loadedModelIds(): string[] {
		return [...this.models.keys()];
	}

	// ------------------------------------------------------------------ memory helpers (upstream demo pattern)

	private bytes(): Uint8Array {
		return new Uint8Array(this.wasm.memory.buffer);
	}

	private put(b: Uint8Array): [number, number] {
		const p = this.wasm.tinyasr_alloc(b.length);
		if (!p) throw new EngineError("tinyasr_alloc returned NULL", "INTERNAL");
		this.bytes().set(b, p);
		return [p, b.length];
	}

	private free([p, n]: [number, number]): void {
		this.wasm.tinyasr_dealloc(p, n);
	}

	private putString(s: string): [number, number] {
		return this.put(encodeCString(s));
	}

	/** Copies float samples into wasm memory, runs `f(ptr)`, always frees. The view is created after the alloc. */
	private withPcm(samples: Float32Array, f: (ptr: number) => number): string | null {
		const n = samples.length;
		const p = this.wasm.tinyasr_alloc(n * 4);
		if (!p) throw new EngineError("tinyasr_alloc returned NULL", "INTERNAL");
		try {
			new Float32Array(this.wasm.memory.buffer, p, n).set(samples);
			return readCString(this.wasm, f(p));
		} finally {
			this.wasm.tinyasr_dealloc(p, n * 4);
		}
	}

	private takeError(ptr: number): string {
		return readCString(this.wasm, ptr) ?? "";
	}

	private parseEvents(json: string | null): TinyAsrEvent[] {
		if (!json) return [];
		try {
			const parsed = JSON.parse(json);
			return Array.isArray(parsed) ? (parsed as TinyAsrEvent[]) : [];
		} catch {
			throw new EngineError("TinyASR returned malformed JSON", "INTERNAL");
		}
	}

	// ------------------------------------------------------------------ lifecycle

	/**
	 * Stores the Silero VAD model every pack needs. Must be called once before `loadModel`.
	 * The bytes are copied into wasm memory; the caller may release its buffer afterwards.
	 */
	setVad(vad: ArrayBuffer | Uint8Array): void {
		this.assertLive();
		if (this.models.size > 0 || this.session || this.file) throw new EngineError("VAD cannot be changed while a model is loaded", "BUSY");
		if (this.vadPointer) this.wasm.tinyasr_dealloc(this.vadPointer, this.vadLength);
		const [p, n] = this.put(vad instanceof Uint8Array ? vad : new Uint8Array(vad));
		this.vadPointer = p;
		this.vadLength = n;
	}

	/** Optional paragraph model (tinypar). Applies to packs loaded afterwards (as upstream documents). */
	setParagraphModel(para: ArrayBuffer | Uint8Array | null): void {
		this.assertLive();
		if (this.models.size > 0 || this.session || this.file) throw new EngineError("Paragraph model cannot be changed while a model is loaded", "BUSY");
		if (this.paraPointer) this.wasm.tinyasr_dealloc(this.paraPointer, this.paraLength);
		this.paraPointer = 0;
		this.paraLength = 0;
		if (!para) return;
		const [p, n] = this.put(para instanceof Uint8Array ? para : new Uint8Array(para));
		this.paraPointer = p;
		this.paraLength = n;
	}

	/**
	 * Loads a recognizer pack (.tzf, uncompressed). The engine validates the file itself: a corrupted or
	 * foreign-version file makes this fail with the engine's reason, never a crash.
	 */
	loadModel(modelId: string, asr: ArrayBuffer | Uint8Array): EngineModelInfo {
		this.assertLive();
		if (this.models.has(modelId)) return this.modelInfo(modelId);
		if (!this.vadPointer) throw new EngineError("VAD must be loaded before a model pack", "INTERNAL");
		const t0 = performance.now();
		const a = this.put(asr instanceof Uint8Array ? asr : new Uint8Array(asr));
		const v: [number, number] = [this.vadPointer, this.vadLength];
		const err = this.wasm.tinyasr_alloc(ERR_BUF);
		this.bytes()[err] = 0;
		let m = 0;
		let reason = "";
		try {
			m = this.wasm.tinyasr_load(a[0], a[1], v[0], v[1], err, ERR_BUF);
			reason = this.takeError(err);
		} finally {
			this.free(a);
			this.wasm.tinyasr_dealloc(err, ERR_BUF);
		}
		if (!m) throw new EngineError(reason || `could not load model ${modelId}`, "MODEL_LOAD_FAILED");
		if (this.paraPointer) {
			const pe = this.wasm.tinyasr_alloc(ERR_BUF);
			this.bytes()[pe] = 0;
			try {
				// 0 only means "no paragraphing"; not fatal
				this.wasm.tinyasr_set_para(m, this.paraPointer, this.paraLength, pe, ERR_BUF);
			} finally {
				this.wasm.tinyasr_dealloc(pe, ERR_BUF);
			}
		}
		const n = this.wasm.tinyasr_lang_count(m);
		const languages: string[] = [];
		for (let i = 0; i < n; i++) {
			const s = readCString(this.wasm, this.wasm.tinyasr_lang(m, i));
			if (s) languages.push(s);
		}
		const loadMs = performance.now() - t0;
		this.models.set(modelId, { pointer: m, languages, chunkMs: this.wasm.tinyasr_chunk_ms(m), loadMs });
		return this.modelInfo(modelId);
	}

	private modelInfo(modelId: string): EngineModelInfo {
		const m = this.models.get(modelId);
		if (!m) throw new EngineError(`Model ${modelId} is not loaded`, "MODEL_NOT_LOADED");
		return { modelId, languages: m.languages, chunkMs: m.chunkMs, loadMs: m.loadMs };
	}

	getModelInfo(modelId: string): EngineModelInfo {
		return this.modelInfo(modelId);
	}

	unloadModel(modelId: string): void {
		const m = this.models.get(modelId);
		if (!m) return;
		if (this.sessionModelId === modelId && this.session) this.sessionCancel();
		if (this.fileModelId === modelId && this.file) this.fileCancel();
		this.wasm.tinyasr_free(m.pointer);
		this.models.delete(modelId);
	}

	unloadAllModels(): void {
		for (const id of [...this.models.keys()]) this.unloadModel(id);
	}

	/** Frees everything. Safe to call more than once. */
	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		try {
			this.sessionCancel();
			this.fileCancel();
			if (this.lidPointer) {
				this.wasm.tinylid_free(this.lidPointer);
				this.lidPointer = 0;
			}
			for (const m of this.models.values()) this.wasm.tinyasr_free(m.pointer);
			this.models.clear();
			if (this.vadPointer) this.wasm.tinyasr_dealloc(this.vadPointer, this.vadLength);
			if (this.paraPointer) this.wasm.tinyasr_dealloc(this.paraPointer, this.paraLength);
			this.vadPointer = this.paraPointer = 0;
		} catch {
			/* best effort during teardown */
		}
	}

	private assertLive(): void {
		if (this.disposed) throw new EngineError("Engine is disposed", "DISPOSED");
	}

	// ------------------------------------------------------------------ language packs

	/** Resolves the user's code to the exact engine code (case-insensitive); throws if the pack lacks it. */
	resolveLanguage(modelId: string, code: string): string {
		const m = this.models.get(modelId);
		if (!m) throw new EngineError(`Model ${modelId} is not loaded`, "MODEL_NOT_LOADED");
		const trimmed = code.trim();
		const wanted = trimmed.toLowerCase();
		if (!wanted) throw new EngineError("A language is required: TinyASR recognizes exactly one language per session", "LANGUAGE_NOT_SUPPORTED");
		if (wanted.includes(",")) {
			throw new EngineError(
				`TinyASR recognizes exactly one language per session, but several were given ("${trimmed}"). Pick one, or use automatic language detection.`,
				"LANGUAGE_NOT_SUPPORTED",
			);
		}
		// "uz" → the model's first variant (uz-Latn) — matches tinyasr_session_new's own rule
		const base = m.languages.find(l => l.toLowerCase() === wanted);
		if (base) return base;
		const variant = m.languages.find(l => l.toLowerCase().startsWith(wanted + "-"));
		if (variant) return variant;
		throw new EngineError(
			`This model does not have the language "${trimmed}". It recognizes exactly one of: ${m.languages.join(", ")}. Pick one, or use automatic language detection.`,
			"LANGUAGE_NOT_SUPPORTED",
		);
	}

	// ------------------------------------------------------------------ live session

	sessionStart(modelId: string, languageCode: string, beam = 1): string {
		this.assertLive();
		if (this.session) throw new EngineError("A session is already running", "BUSY");
		const m = this.models.get(modelId);
		if (!m) throw new EngineError(`Model ${modelId} is not loaded`, "MODEL_NOT_LOADED");
		const lang = this.resolveLanguage(modelId, languageCode);
		const l = this.putString(lang);
		const err = this.wasm.tinyasr_alloc(ERR_BUF);
		this.bytes()[err] = 0;
		let s = 0;
		let reason = "";
		try {
			s = this.wasm.tinyasr_session_new(m.pointer, l[0], this.wasm.tinyasr_clock(), beam, 0, err, ERR_BUF);
			reason = this.takeError(err);
		} finally {
			this.free(l);
			this.wasm.tinyasr_dealloc(err, ERR_BUF);
		}
		if (!s) throw new EngineError(reason || "could not start recognition", "SESSION_FAILED");
		this.session = s;
		this.sessionModelId = modelId;
		return lang;
	}

	/** Feeds 16 kHz mono float samples; returns the events this chunk produced (partial / commit / eou). */
	sessionPush(samples: Float32Array): TinyAsrEvent[] {
		this.assertLive();
		if (!this.session) throw new EngineError("No session is running", "INTERNAL");
		if (samples.length === 0) return [];
		return this.parseEvents(this.withPcm(samples, p => this.wasm.tinyasr_session_push(this.session, p, samples.length)));
	}

	/** Ends the session; returns the final events (last commit, a tinypar `replace`, a final `eou`). */
	sessionFinish(): TinyAsrEvent[] {
		this.assertLive();
		if (!this.session) return [];
		const s = this.session;
		this.session = 0;
		this.sessionModelId = null;
		try {
			return this.parseEvents(readCString(this.wasm, this.wasm.tinyasr_session_finish(s)));
		} finally {
			this.wasm.tinyasr_session_free(s);
		}
	}

	sessionSetContext(ctx: ContextBias): void {
		this.assertLive();
		if (!this.session) return;
		const t = ctx.title ? this.putString(ctx.title) : null;
		const d = ctx.description ? this.putString(ctx.description) : null;
		const c = ctx.caption ? this.putString(ctx.caption) : null;
		try {
			this.wasm.tinyasr_session_set_context(this.session, t ? t[0] : 0, d ? d[0] : 0, c ? c[0] : 0, ctx.score ?? 0);
		} finally {
			if (t) this.free(t);
			if (d) this.free(d);
			if (c) this.free(c);
		}
	}

	/** Drops the session without finishing it (the text committed so far stays with the caller). */
	sessionCancel(): void {
		if (!this.session) return;
		this.wasm.tinyasr_session_free(this.session);
		this.session = 0;
		this.sessionModelId = null;
	}

	// ------------------------------------------------------------------ file transcription

	fileStart(modelId: string, languageCode: string, beam = 1): string {
		this.assertLive();
		if (this.file) throw new EngineError("A file transcription is already running", "BUSY");
		const m = this.models.get(modelId);
		if (!m) throw new EngineError(`Model ${modelId} is not loaded`, "MODEL_NOT_LOADED");
		const lang = this.resolveLanguage(modelId, languageCode);
		const l = this.putString(lang);
		const err = this.wasm.tinyasr_alloc(ERR_BUF);
		this.bytes()[err] = 0;
		let f = 0;
		let reason = "";
		try {
			f = this.wasm.tinyasr_file_new(m.pointer, l[0], beam, err, ERR_BUF);
			reason = this.takeError(err);
		} finally {
			this.free(l);
			this.wasm.tinyasr_dealloc(err, ERR_BUF);
		}
		if (!f) throw new EngineError(reason || "could not start file transcription", "FILE_FAILED");
		this.file = f;
		this.fileModelId = modelId;
		return lang;
	}

	/** Feeds samples in ≤ FILE_PUSH_SAMPLES pieces and drains every ready piece. */
	filePush(samples: Float32Array): FilePiece[] {
		this.assertLive();
		if (!this.file) throw new EngineError("No file transcription is running", "INTERNAL");
		const out: FilePiece[] = [];
		for (let off = 0; off < samples.length; off += FILE_PUSH_SAMPLES) {
			const piece = samples.subarray(off, Math.min(off + FILE_PUSH_SAMPLES, samples.length));
			this.withPcm(piece, p => {
				this.wasm.tinyasr_file_push(this.file, p, piece.length);
				return 0;
			});
			out.push(...this.drainFile());
		}
		return out;
	}

	private drainFile(): FilePiece[] {
		const out: FilePiece[] = [];
		for (let r = this.wasm.tinyasr_file_next(this.file); r; r = this.wasm.tinyasr_file_next(this.file)) {
			const json = readCString(this.wasm, r);
			if (!json) break;
			try {
				out.push(...(JSON.parse(json) as FilePiece[]));
			} catch {
				throw new EngineError("TinyASR returned malformed JSON", "INTERNAL");
			}
		}
		return out;
	}

	fileFinish(): FilePiece[] {
		this.assertLive();
		if (!this.file) return [];
		const f = this.file;
		try {
			this.wasm.tinyasr_file_finish(f);
			return this.drainFile();
		} finally {
			this.file = 0;
			this.fileModelId = null;
			this.wasm.tinyasr_file_free(f);
		}
	}

	/** 0..1 of the audio pushed so far (relative to the total the caller announced), else -1. */
	fileProgress(): number {
		return this.file ? this.wasm.tinyasr_file_progress(this.file) : -1;
	}

	/** Decoded position in seconds. */
	filePosition(): number {
		return this.file ? this.wasm.tinyasr_file_position(this.file) : -1;
	}

	fileCancel(): void {
		if (!this.file) return;
		this.wasm.tinyasr_file_free(this.file);
		this.file = 0;
		this.fileModelId = null;
	}

	// ------------------------------------------------------------------ spoken language identification (tinylid)

	loadLid(lid: ArrayBuffer | Uint8Array): string[] {
		this.assertLive();
		if (this.lidPointer) {
			this.wasm.tinylid_free(this.lidPointer);
			this.lidPointer = 0;
		}
		const b = lid instanceof Uint8Array ? lid : new Uint8Array(lid);
		const p = this.wasm.tinylid_alloc(b.length);
		if (!p) throw new EngineError("tinylid_alloc returned NULL", "INTERNAL");
		this.bytes().set(b, p);
		let h = 0;
		try {
			h = this.wasm.tinylid_load(p, b.length);
		} finally {
			this.wasm.tinylid_dealloc(p, b.length);
		}
		if (!h) throw new EngineError("tinylid could not read its model file", "LID_FAILED");
		this.lidPointer = h;
		if (this.vadPointer) this.wasm.tinylid_set_vad(h, this.vadPointer, this.vadLength);
		const n = this.wasm.tinylid_num_languages(h);
		const langs: string[] = [];
		for (let i = 0; i < n; i++) {
			const s = readCString(this.wasm, this.wasm.tinylid_language(h, i));
			if (s) langs.push(s);
		}
		this.lidLanguages = langs;
		return [...langs];
	}

	get lidLanguageList(): readonly string[] {
		return this.lidLanguages;
	}

	get lidLoaded(): boolean {
		return this.lidPointer !== 0;
	}

	/**
	 * `tinylid_detect`: which of `candidates` (engine codes the available packs offer) is spoken in `samples`.
	 * Returns null when there is no speech (rc 0). The likeliest candidate is returned even when the speech is in
	 * none of them — the caller must apply its confidence threshold to `p`.
	 */
	detectLanguage(samples: Float32Array, candidates: readonly string[]): LidResult | null {
		this.assertLive();
		if (!this.lidPointer) throw new EngineError("Language identification model is not loaded", "LID_FAILED");
		if (samples.length === 0 || candidates.length === 0) return null;
		const cand = this.putString(candidates.join(","));
		const n = samples.length;
		const ap = this.wasm.tinylid_alloc(n * 4);
		const lo = this.wasm.tinylid_alloc(32);
		const po = this.wasm.tinylid_alloc(4);
		try {
			new Float32Array(this.wasm.memory.buffer, ap, n).set(samples);
			const rc = this.wasm.tinylid_detect(this.lidPointer, ap, n, cand[0], lo, 32, po);
			if (rc !== 1) return null;
			const language = readCString(this.wasm, lo) ?? "";
			const p = new Float32Array(this.wasm.memory.buffer, po, 1)[0];
			return language ? { language, p } : null;
		} finally {
			this.free(cand);
			this.wasm.tinylid_dealloc(ap, n * 4);
			this.wasm.tinylid_dealloc(lo, 32);
			this.wasm.tinylid_dealloc(po, 4);
		}
	}
}

export type { FilePiece, TinyAsrEvent, Word };

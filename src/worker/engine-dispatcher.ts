/**
 * The one place that turns protocol requests into EngineCore calls. Used by the Worker shim
 * (engine-worker.ts, which posts the responses) and by the main-thread fallback (worker-client.ts), so both
 * paths run exactly the same code.
 */
import { EngineCore, EngineError } from "@/engine/engine-core";
import type { EngineRequest, EngineResponse } from "@/worker/protocol";

export function decodeBase64(b64: string): ArrayBuffer {
	const bin = atob(b64);
	const bytes = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
	return bytes.buffer;
}

export class EngineDispatcher {
	private core: EngineCore | null = null;

	get isReady(): boolean {
		return this.core !== null && !this.core.isDisposed;
	}

	/** Handles one request; never throws — errors come back as an ERROR response. */
	async handle(req: EngineRequest): Promise<EngineResponse> {
		try {
			return await this.dispatch(req);
		} catch (e) {
			return {
				id: req.id,
				type: "ERROR",
				code: e instanceof EngineError ? e.code : "INTERNAL",
				message: e instanceof Error ? e.message : String(e),
			};
		}
	}

	private async dispatch(req: EngineRequest): Promise<EngineResponse> {
		if (!this.core && req.type !== "INIT") throw new EngineError("Engine is not initialized", "DISPOSED");
		const core = this.core as EngineCore;
		switch (req.type) {
			case "INIT": {
				this.core?.dispose();
				this.core = await EngineCore.create([
					{ bytes: decodeBase64(req.wasmRelaxedB64), mode: "relaxed-simd" },
					{ bytes: decodeBase64(req.wasmPlainB64), mode: "simd128" },
				]);
				return { id: req.id, type: "READY", abiVersion: this.core.abiVersion, simd: this.core.simdMode, mode: req.mode };
			}
			case "SET_VAD":
				core.setVad(req.vad);
				return { id: req.id, type: "OK" };
			case "SET_PARA":
				core.setParagraphModel(req.para);
				return { id: req.id, type: "OK" };
			case "LOAD_MODEL": {
				const info = core.loadModel(req.modelId, req.asr);
				return { id: req.id, type: "MODEL_LOADED", modelId: info.modelId, languages: [...info.languages], chunkMs: info.chunkMs, loadMs: info.loadMs };
			}
			case "UNLOAD_MODEL":
				core.unloadModel(req.modelId);
				return { id: req.id, type: "OK" };
			case "LOAD_LID":
				return { id: req.id, type: "LID_LOADED", languages: core.loadLid(req.lid) };
			case "LID_DETECT": {
				const r = core.detectLanguage(new Float32Array(req.samples), req.candidates);
				return { id: req.id, type: "LID_RESULT", language: r?.language ?? null, p: r?.p ?? 0 };
			}
			case "SESSION_START":
				return { id: req.id, type: "SESSION_STARTED", language: core.sessionStart(req.modelId, req.languageCode, req.beam) };
			case "SESSION_PUSH":
				return { id: req.id, type: "EVENTS", events: core.sessionPush(new Float32Array(req.samples)) };
			case "SESSION_FINISH":
				return { id: req.id, type: "EVENTS", events: core.sessionFinish() };
			case "SESSION_SET_CONTEXT":
				core.sessionSetContext({ title: req.title, description: req.description, caption: req.caption, score: req.score });
				return { id: req.id, type: "OK" };
			case "SESSION_CANCEL":
				core.sessionCancel();
				return { id: req.id, type: "OK" };
			case "FILE_START":
				core.fileStart(req.modelId, req.languageCode, req.beam);
				return { id: req.id, type: "OK" };
			case "FILE_PUSH":
				return { id: req.id, type: "FILE_PIECES", pieces: core.filePush(new Float32Array(req.samples)), position: core.filePosition() };
			case "FILE_FINISH":
				return { id: req.id, type: "FILE_PIECES", pieces: core.fileFinish(), position: -1 };
			case "FILE_CANCEL":
				core.fileCancel();
				return { id: req.id, type: "OK" };
			case "DISPOSE":
				core.dispose();
				this.core = null;
				return { id: req.id, type: "DISPOSED" };
			default:
				throw new Error(`Unknown request type ${(req as EngineRequest).type}`);
		}
	}
}

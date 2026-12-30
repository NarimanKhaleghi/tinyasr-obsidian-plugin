/**
 * Message contract between the plugin (main thread) and the engine host — a dedicated Web Worker when the host
 * allows one, or the same engine code running inline on the main thread (see worker-client.ts).
 * Documented for humans in docs/ENGINE_PROTOCOL.md. Requests carry `id`; every request gets exactly one response
 * with the same `id`, in order (the engine is sequential by design: one session, one file).
 */
import type { FilePiece, TinyAsrEvent } from "@/types/engine";

export type EngineRequest =
	| { id: number; type: "INIT"; wasmRelaxedB64: string; wasmPlainB64: string; mode: EngineHostMode }
	| { id: number; type: "SET_VAD"; vad: ArrayBuffer }
	| { id: number; type: "SET_PARA"; para: ArrayBuffer | null }
	| { id: number; type: "LOAD_MODEL"; modelId: string; asr: ArrayBuffer }
	| { id: number; type: "UNLOAD_MODEL"; modelId: string }
	| { id: number; type: "LOAD_LID"; lid: ArrayBuffer }
	| { id: number; type: "LID_DETECT"; samples: ArrayBuffer; candidates: string[] }
	| { id: number; type: "SESSION_START"; modelId: string; languageCode: string; beam: number }
	| { id: number; type: "SESSION_PUSH"; samples: ArrayBuffer }
	| { id: number; type: "SESSION_FINISH" }
	| { id: number; type: "SESSION_SET_CONTEXT"; title: string | null; description: string | null; caption: string | null; score: number }
	| { id: number; type: "SESSION_CANCEL" }
	| { id: number; type: "FILE_START"; modelId: string; languageCode: string; beam: number }
	| { id: number; type: "FILE_PUSH"; samples: ArrayBuffer }
	| { id: number; type: "FILE_FINISH" }
	| { id: number; type: "FILE_CANCEL" }
	| { id: number; type: "DISPOSE" };

export type EngineResponse =
	| { id: number; type: "READY"; abiVersion: number; simd: string; mode: EngineHostMode }
	| { id: number; type: "OK" }
	| { id: number; type: "MODEL_LOADED"; modelId: string; languages: string[]; chunkMs: number; loadMs: number }
	| { id: number; type: "LID_LOADED"; languages: string[] }
	| { id: number; type: "LID_RESULT"; language: string | null; p: number }
	| { id: number; type: "SESSION_STARTED"; language: string }
	| { id: number; type: "EVENTS"; events: TinyAsrEvent[] }
	| { id: number; type: "FILE_PIECES"; pieces: FilePiece[]; position: number }
	| { id: number; type: "DISPOSED" }
	| { id: number; type: "ERROR"; code: string; message: string };

export type EngineHostMode = "worker" | "inline";

/** Which response type each request type produces (the host's `request` is typed from this). */
export interface RequestResponseMap {
	SET_VAD: "OK";
	SET_PARA: "OK";
	LOAD_MODEL: "MODEL_LOADED";
	UNLOAD_MODEL: "OK";
	LOAD_LID: "LID_LOADED";
	LID_DETECT: "LID_RESULT";
	SESSION_START: "SESSION_STARTED";
	SESSION_PUSH: "EVENTS";
	SESSION_FINISH: "EVENTS";
	SESSION_SET_CONTEXT: "OK";
	SESSION_CANCEL: "OK";
	FILE_START: "OK";
	FILE_PUSH: "FILE_PIECES";
	FILE_FINISH: "FILE_PIECES";
	FILE_CANCEL: "OK";
	DISPOSE: "DISPOSED";
	INIT: "READY";
}

/** A request without the host-managed fields; `Omit` is applied per union member (a plain Omit on the union would keep only the common keys). */
export type EngineRequestInput = {
	[K in keyof RequestResponseMap]: Omit<Extract<EngineRequest, { type: K }>, "id" | "mode">;
}[keyof RequestResponseMap];
export type EngineResponseOf<K extends keyof RequestResponseMap> = Extract<EngineResponse, { type: RequestResponseMap[K] }>;

/** Requests whose ArrayBuffer must be transferred (zero copy) to the worker. */
export function transferablesOf(req: EngineRequest): ArrayBuffer[] {
	switch (req.type) {
		case "SET_VAD":
			return [req.vad];
		case "SET_PARA":
			return req.para ? [req.para] : [];
		case "LOAD_MODEL":
			return [req.asr];
		case "LOAD_LID":
			return [req.lid];
		case "LID_DETECT":
			return [req.samples];
		case "SESSION_PUSH":
			return [req.samples];
		case "FILE_PUSH":
			return [req.samples];
		default:
			return [];
	}
}

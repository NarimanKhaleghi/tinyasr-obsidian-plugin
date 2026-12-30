/**
 * The Web Worker entry: a plain script bundled to an IIFE string by scripts/build-worker.mjs and started from a
 * Blob URL by worker-client.ts. It only forwards protocol messages to the shared EngineDispatcher and posts the
 * responses back. Globals used: `self`, `postMessage`, `atob`, `performance`, `TextEncoder/Decoder`, `WebAssembly`.
 */
import { EngineDispatcher } from "@/worker/engine-dispatcher";
import type { EngineRequest, EngineResponse } from "@/worker/protocol";

declare const self: DedicatedWorkerGlobalScope;

const dispatcher = new EngineDispatcher();

self.onmessage = (ev: MessageEvent<EngineRequest>) => {
	const req = ev.data;
	dispatcher.handle(req.type === "INIT" ? { ...req, mode: "worker" } : req).then((res: EngineResponse) => self.postMessage(res));
};

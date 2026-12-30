/**
 * EngineHost: the plugin's single handle to the engine, whoever runs it.
 *
 * Strategy (ADR-0001): start a dedicated Web Worker from a Blob URL and shake hands with it. If the host refuses
 * blob workers (a Content-Security-Policy some WebViews apply — documented for Obsidian mobile by other plugins)
 * the handshake fails or times out, and the SAME dispatcher runs inline on the main thread instead. The caller
 * learns which one it got through `mode`, so the UI can say so honestly. Nothing is cached across plugin reloads.
 */
import { EngineDispatcher } from "@/worker/engine-dispatcher";
import { transferablesOf, type EngineHostMode, type EngineRequest, type EngineRequestInput, type EngineResponse, type EngineResponseOf } from "@/worker/protocol";

export interface EngineHost {
	readonly mode: EngineHostMode;
	readonly simd: string;
	readonly abiVersion: number;
	/** Sends one request and resolves with its typed response (an ERROR response rejects). */
	request<R extends EngineRequestInput>(req: R): Promise<EngineResponseOf<R["type"]>>;
	dispose(): Promise<void>;
}

export class EngineHostError extends Error {
	constructor(message: string, readonly code: string) {
		super(message);
		this.name = "EngineHostError";
	}
}

export interface CreateEngineHostOptions {
	/** Worker source (an IIFE string). When empty, the inline host is used directly. */
	workerSource: string;
	wasmRelaxedB64: string;
	wasmPlainB64: string;
	handshakeTimeoutMs?: number;
	/** Hook for the UI/log: the worker could not be used and why. */
	onFallback?: (reason: string) => void;
}

const nextId = (() => {
	let n = 0;
	return () => ++n;
})();

abstract class BaseHost {
	private queue: Promise<unknown> = Promise.resolve();
	abstract readonly mode: EngineHostMode;
	abstract get simd(): string;
	abstract get abiVersion(): number;
	protected abstract send(req: EngineRequest): Promise<EngineResponse>;
	abstract dispose(): Promise<void>;

	/** Requests are serialized: the engine is sequential and its objects are not re-entrant. */
	request<R extends EngineRequestInput>(req: R): Promise<EngineResponseOf<R["type"]>> {
		const run = async () => {
			const res = await this.send({ ...req, id: nextId() } as EngineRequest);
			if (res.type === "ERROR") throw new EngineHostError(res.message, res.code);
			return res as EngineResponseOf<R["type"]>;
		};
		const p = this.queue.then(run, run);
		this.queue = p.catch(() => undefined);
		return p;
	}
}

class WorkerEngineHost extends BaseHost {
	readonly mode = "worker" as const;
	readonly simd: string;
	readonly abiVersion: number;
	private worker: Worker;
	private url: string;
	private pending = new Map<number, { resolve: (r: EngineResponse) => void; reject: (e: Error) => void }>();

	private constructor(worker: Worker, url: string, ready: { abiVersion: number; simd: string }) {
		super();
		this.worker = worker;
		this.url = url;
		this.abiVersion = ready.abiVersion;
		this.simd = ready.simd;
		worker.onmessage = (ev: MessageEvent<EngineResponse>) => {
			const res = ev.data;
			const p = this.pending.get(res.id);
			if (!p) return;
			this.pending.delete(res.id);
			p.resolve(res);
		};
		worker.onerror = ev => {
			const err = new Error(`Engine worker error: ${ev.message || "unknown"}`);
			for (const [, p] of this.pending) p.reject(err);
			this.pending.clear();
		};
	}

	static async start(source: string, init: Omit<Extract<EngineRequest, { type: "INIT" }>, "id" | "mode">, timeoutMs: number): Promise<WorkerEngineHost> {
		const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
		let worker: Worker;
		try {
			worker = new Worker(url);
		} catch (e) {
			URL.revokeObjectURL(url);
			throw new Error(`new Worker(blob) threw: ${e instanceof Error ? e.message : String(e)}`);
		}
		const id = nextId();
		const ready = await new Promise<{ abiVersion: number; simd: string }>((resolve, reject) => {
			let settled = false;
			const timer = setTimeout(() => {
				if (settled) return;
				settled = true;
				reject(new Error(`no READY within ${timeoutMs} ms`));
			}, timeoutMs);
			const fail = (e: Error) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				reject(e);
			};
			worker.onerror = ev => fail(new Error(`worker error: ${ev.message || "unknown"}`));
			worker.onmessage = (ev: MessageEvent<EngineResponse>) => {
				const res = ev.data;
				if (!res || res.id !== id) return;
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				if (res.type === "READY") resolve({ abiVersion: res.abiVersion, simd: res.simd });
				else if (res.type === "ERROR") reject(new EngineHostError(res.message, res.code));
				else reject(new Error(`unexpected handshake response ${String(res.type)}`));
			};
			worker.postMessage({ ...init, mode: "worker", id } satisfies EngineRequest);
		}).catch(e => {
			worker.terminate();
			URL.revokeObjectURL(url);
			throw e;
		});
		return new WorkerEngineHost(worker, url, ready);
	}

	protected send(req: EngineRequest): Promise<EngineResponse> {
		return new Promise((resolve, reject) => {
			this.pending.set(req.id, { resolve, reject });
			try {
				this.worker.postMessage(req, transferablesOf(req));
			} catch (e) {
				this.pending.delete(req.id);
				reject(e instanceof Error ? e : new Error(String(e)));
			}
		});
	}

	async dispose(): Promise<void> {
		try {
			await Promise.race([
				this.request({ type: "DISPOSE" }),
				new Promise(resolve => setTimeout(resolve, 2000)),
			]);
		} catch {
			/* the worker is gone either way */
		}
		this.worker.terminate();
		URL.revokeObjectURL(this.url);
		this.pending.clear();
	}
}

class InlineEngineHost extends BaseHost {
	readonly mode = "inline" as const;
	readonly simd: string;
	readonly abiVersion: number;
	private dispatcher: EngineDispatcher;

	private constructor(ready: { abiVersion: number; simd: string }) {
		super();
		this.abiVersion = ready.abiVersion;
		this.simd = ready.simd;
		this.dispatcher = new EngineDispatcher();
	}

	static async create(init: Omit<Extract<EngineRequest, { type: "INIT" }>, "id" | "mode">): Promise<InlineEngineHost> {
		const dispatcher = new EngineDispatcher();
		const res = await dispatcher.handle({ ...init, mode: "inline", id: nextId() } satisfies EngineRequest);
		if (res.type === "ERROR") throw new EngineHostError(res.message, res.code);
		if (res.type !== "READY") throw new Error(`unexpected handshake response ${String(res.type)}`);
		const host = new InlineEngineHost({ abiVersion: res.abiVersion, simd: res.simd });
		host.dispatcher = dispatcher;
		return host;
	}

	protected async send(req: EngineRequest): Promise<EngineResponse> {
		// Let the browser paint and run input events before each synchronous engine call.
		await new Promise<void>(resolve => setTimeout(resolve, 0));
		return this.dispatcher.handle(req.type === "INIT" ? { ...req, mode: "inline" } : req);
	}

	async dispose(): Promise<void> {
		await this.send({ type: "DISPOSE", id: nextId() } as EngineRequest);
	}
}

export async function createEngineHost(opts: CreateEngineHostOptions): Promise<EngineHost> {
	const init = { type: "INIT" as const, wasmRelaxedB64: opts.wasmRelaxedB64, wasmPlainB64: opts.wasmPlainB64 };
	const timeoutMs = opts.handshakeTimeoutMs ?? 10_000;
	if (opts.workerSource && typeof Worker === "function" && typeof Blob === "function" && typeof URL.createObjectURL === "function") {
		try {
			return await WorkerEngineHost.start(opts.workerSource, init, timeoutMs);
		} catch (e) {
			const reason = e instanceof Error ? e.message : String(e);
			opts.onFallback?.(reason);
		}
	} else if (opts.workerSource) {
		opts.onFallback?.("Worker/Blob/URL.createObjectURL unavailable");
	}
	return InlineEngineHost.create(init);
}

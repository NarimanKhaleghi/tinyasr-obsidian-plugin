/**
 * Model downloads with SHA-256 verification, progress, cancel and one automatic retry (spec FR-MOD-003/004/007).
 *
 * Network use is limited to the pinned, immutable upstream files listed in the catalog (or a mirror the user
 * configured). No audio, text or vault data is ever sent; see docs/PRIVACY.md. Downloads use streaming `fetch`
 * when the host allows it (for progress) and Obsidian's `requestUrl` otherwise (no CORS, no progress).
 */
import { requestUrl } from "obsidian";
import { sha256Hex } from "@/models/sha256";

export class DownloadError extends Error {
	constructor(
		message: string,
		readonly code: "CANCELLED" | "HTTP" | "CHECKSUM" | "NETWORK" | "ABORTED",
	) {
		super(message);
		this.name = "DownloadError";
	}
}

export interface DownloadOptions {
	onProgress?: (receivedBytes: number, totalBytes: number | null) => void;
	signal?: AbortSignal;
	/** Pinned size, used to verify completeness and to show progress when the server sends no length. */
	expectedBytes?: number;
	expectedSha256?: string;
}

export async function gunzipBytes(gz: ArrayBuffer): Promise<ArrayBuffer> {
	if (typeof DecompressionStream === "undefined") throw new DownloadError("This device cannot decompress the model files (DecompressionStream missing).", "NETWORK");
	const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"));
	return new Response(stream).arrayBuffer();
}

export async function downloadBytes(url: string, opts: DownloadOptions = {}): Promise<ArrayBuffer> {
	try {
		return await downloadViaFetch(url, opts);
	} catch (e) {
		if (e instanceof DownloadError && (e.code === "CANCELLED" || e.code === "CHECKSUM" || e.code === "HTTP")) throw e;
		// fetch failed (CORS, CSP, offline): requestUrl has no CORS restrictions
		opts.onProgress?.(0, opts.expectedBytes ?? null);
		return await downloadViaRequestUrl(url, opts);
	}
}

async function downloadViaFetch(url: string, opts: DownloadOptions): Promise<ArrayBuffer> {
	if (typeof fetch !== "function") throw new DownloadError("fetch unavailable", "NETWORK");
	const { signal } = opts;
	if (signal?.aborted) throw new DownloadError("Download cancelled", "CANCELLED");
	const res = await fetch(url, { signal, cache: "force-cache", credentials: "omit" });
	if (!res.ok) throw new DownloadError(`HTTP ${res.status} from the model host`, "HTTP");
	const total = res.body ? Number(res.headers.get("content-length")) || null : null;
	const reader = res.body?.getReader();
	if (!reader) {
		const buf = await res.arrayBuffer();
		opts.onProgress?.(buf.byteLength, buf.byteLength);
		return buf;
	}
	const parts: Uint8Array[] = [];
	let received = 0;
	for (;;) {
		if (signal?.aborted) {
			reader.cancel().catch(() => undefined);
			throw new DownloadError("Download cancelled", "CANCELLED");
		}
		const { done, value } = await reader.read();
		if (done) break;
		parts.push(value);
		received += value.byteLength;
		opts.onProgress?.(received, total ?? opts.expectedBytes ?? null);
	}
	const out = new Uint8Array(received);
	let off = 0;
	for (const p of parts) { out.set(p, off); off += p.byteLength; }
	return out.buffer;
}

async function downloadViaRequestUrl(url: string, opts: DownloadOptions): Promise<ArrayBuffer> {
	if (opts.signal?.aborted) throw new DownloadError("Download cancelled", "CANCELLED");
	// requestUrl cannot be aborted; the signal is checked afterwards and the result discarded
	const res = await requestUrl({ url, method: "GET" });
	if (opts.signal?.aborted) throw new DownloadError("Download cancelled", "CANCELLED");
	if (res.status < 200 || res.status >= 300) throw new DownloadError(`HTTP ${res.status} from the model host`, "HTTP");
	const buf = res.arrayBuffer;
	opts.onProgress?.(buf.byteLength, buf.byteLength);
	return buf;
}

/** Verifies size (when pinned) and SHA-256; throws DownloadError("CHECKSUM") on mismatch. */
export async function verifyDownload(buf: ArrayBuffer, opts: { expectedBytes?: number; expectedSha256?: string }): Promise<string> {
	if (opts.expectedBytes !== undefined && buf.byteLength !== opts.expectedBytes) {
		throw new DownloadError(`Incomplete download: got ${buf.byteLength} bytes, expected ${opts.expectedBytes}`, "CHECKSUM");
	}
	const hash = await sha256Hex(buf);
	if (opts.expectedSha256 !== undefined && hash !== opts.expectedSha256) {
		throw new DownloadError("Checksum mismatch: the downloaded file does not match the pinned model. Nothing was installed.", "CHECKSUM");
	}
	return hash;
}

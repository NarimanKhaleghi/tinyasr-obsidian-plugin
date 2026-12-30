/**
 * ModelManager: the only place that decides what is installed, downloads what is missing (with checksum
 * verification), caches it in the AssetStore and loads it into the engine. Only what the user needs is fetched:
 * the VAD once, the one pack of the chosen language, tinylid only for automatic language detection, tinypar only
 * when paragraphing is on (spec FR-MOD-001…009).
 */
import { CATALOG, packById, type CatalogModel } from "@/models/catalog";
import { DownloadError, downloadBytes, gunzipBytes, verifyDownload } from "@/models/downloader";
import { sha256Hex } from "@/models/sha256";
import type { AssetStore, StoredAsset } from "@/models/storage";
import { EngineHostError, type EngineHost } from "@/worker/worker-client";

export interface InstallProgress {
	/** what is happening, in human words */
	phase: "downloading" | "verifying" | "storing" | "loading" | "done";
	receivedBytes: number;
	totalBytes: number | null;
}

export interface InstalledAssetInfo {
	id: string;
	sha256: string;
	bytes: number;
	storedAt: number;
	/** loaded in the engine right now */
	loaded: boolean;
}

const keyPack = (id: string) => `pack:${id}`;
const VAD = "vad";
const LID = "lid";
const PARA = "para";

export class ModelManagerError extends Error {
	constructor(message: string, readonly cause?: unknown) {
		super(message);
		this.name = "ModelManagerError";
	}
}

export class ModelManager {
	private loadedPacks = new Set<string>();
	private vadLoaded = false;
	private paraLoaded = false;
	private lidLoaded = false;
	private inflight = new Map<string, Promise<void>>();

	constructor(
		private readonly store: AssetStore,
		private readonly hostProvider: () => EngineHost | null,
		private readonly baseUrl: () => string,
	) {}

	private host(): EngineHost {
		const host = this.hostProvider();
		if (!host) throw new ModelManagerError("The speech engine is not ready. Open Settings → TinyASR and restart the engine, then try again.");
		return host;
	}

	/** The URL a catalog asset is downloaded from. */
	assetUrl(asset: string): string {
		const base = this.baseUrl().trim();
		return `${base.replace(/\/+$/, "")}/${asset.replace(/^\/+/, "")}`;
	}

	async listInstalled(): Promise<InstalledAssetInfo[]> {
		const all = await this.store.list();
		return all
			.sort((a, b) => a.id.localeCompare(b.id))
			.map(a => ({ id: a.id, sha256: a.sha256, bytes: a.bytes, storedAt: a.storedAt, loaded: this.isLoaded(a.id) }));
	}

	isLoaded(assetId: string): boolean {
		if (assetId === VAD) return this.vadLoaded;
		if (assetId === LID) return this.lidLoaded;
		if (assetId === PARA) return this.paraLoaded;
		return this.loadedPacks.has(assetId.replace(/^pack:/, ""));
	}

	async isPackInstalled(packId: string): Promise<boolean> {
		return this.loadedPacks.has(packId) || (await this.store.get(keyPack(packId))) !== null;
	}

	async storedBytes(): Promise<number> {
		return this.store.usage();
	}

	// ------------------------------------------------------------------ VAD (needed by every pack)

	async ensureVad(onProgress?: (p: InstallProgress) => void): Promise<void> {
		if (this.vadLoaded) return;
		await this.single(VAD, async () => {
			const a = CATALOG.auxiliary.vad;
			const stored = await this.obtain(VAD, a.asset, a.bytes, a.sha256, onProgress);
			await this.host().request({ type: "SET_VAD", vad: stored.bytes });
			this.vadLoaded = true;
		});
	}

	async ensureParagraphModel(onProgress?: (p: InstallProgress) => void): Promise<void> {
		if (this.paraLoaded) return;
		await this.ensureVad();
		await this.single(PARA, async () => {
			const a = CATALOG.auxiliary.para;
			const stored = await this.obtain(PARA, a.asset, a.bytes, a.sha256, onProgress);
			await this.host().request({ type: "SET_PARA", para: stored.bytes });
			this.paraLoaded = true;
		});
	}

	async disableParagraphModel(): Promise<void> {
		if (!this.paraLoaded) return;
		await this.host().request({ type: "SET_PARA", para: null });
		this.paraLoaded = false;
	}

	// ------------------------------------------------------------------ packs

	async ensurePack(packId: string, onProgress?: (p: InstallProgress) => void, signal?: AbortSignal): Promise<CatalogModel> {
		const pack = packById(packId);
		if (!pack) throw new ModelManagerError(`Unknown model pack "${packId}"`);
		if (this.loadedPacks.has(packId)) return pack;
		await this.ensureVad();
		await this.single(keyPack(packId), async () => {
			const stored = await this.obtain(keyPack(packId), pack.asset, pack.compressedBytes, pack.sha256, onProgress, signal);
			onProgress?.({ phase: "loading", receivedBytes: pack.compressedBytes, totalBytes: pack.compressedBytes });
			try {
				await this.host().request({ type: "LOAD_MODEL", modelId: packId, asr: stored.bytes });
			} catch (e) {
				// the engine rejected the bytes: drop the cache entry so the next attempt downloads again
				await this.store.delete(keyPack(packId)).catch(() => undefined);
				throw new ModelManagerError(`The engine could not load "${packId}": ${e instanceof EngineHostError ? e.message : String(e)}`, e);
			}
			this.loadedPacks.add(packId);
			onProgress?.({ phase: "done", receivedBytes: pack.compressedBytes, totalBytes: pack.compressedBytes });
		});
		return pack;
	}

	async unloadPack(packId: string): Promise<void> {
		if (!this.loadedPacks.has(packId)) return;
		await this.host().request({ type: "UNLOAD_MODEL", modelId: packId });
		this.loadedPacks.delete(packId);
	}

	async deletePack(packId: string): Promise<void> {
		await this.unloadPack(packId);
		await this.store.delete(keyPack(packId));
	}

	/** Frees every loaded pack (keeps the cache). Used before large jobs on memory-constrained devices. */
	async unloadAllPacks(): Promise<void> {
		for (const id of [...this.loadedPacks]) await this.unloadPack(id);
	}

	// ------------------------------------------------------------------ language identification

	async ensureLid(onProgress?: (p: InstallProgress) => void, signal?: AbortSignal): Promise<void> {
		if (this.lidLoaded) return;
		await this.ensureVad();
		await this.single(LID, async () => {
			const a = CATALOG.auxiliary.lid;
			const stored = await this.obtain(LID, a.asset, a.bytes, a.sha256, onProgress, signal);
			await this.host().request({ type: "LOAD_LID", lid: stored.bytes });
			this.lidLoaded = true;
		});
	}

	get lidReady(): boolean {
		return this.lidLoaded;
	}

	async deleteLid(): Promise<void> {
		await this.store.delete(LID);
		this.lidLoaded = false; // the engine keeps its copy until the host is recreated; nothing is downloaded again meanwhile
	}

	async deleteParagraphModel(): Promise<void> {
		await this.disableParagraphModel();
		await this.store.delete(PARA);
	}

	async clearCache(): Promise<void> {
		for (const id of [...this.loadedPacks]) await this.unloadPack(id);
		this.lidLoaded = false;
		this.paraLoaded = false;
		this.vadLoaded = false;
		await this.store.clear();
	}

	/** Called after the engine host was recreated: nothing is loaded any more. */
	markAllUnloaded(): void {
		this.loadedPacks.clear();
		this.vadLoaded = false;
		this.paraLoaded = false;
		this.lidLoaded = false;
	}

	// ------------------------------------------------------------------ internals

	private async single(key: string, run: () => Promise<void>): Promise<void> {
		const running = this.inflight.get(key);
		if (running) return running;
		const p = run().finally(() => this.inflight.delete(key));
		this.inflight.set(key, p);
		return p;
	}

	/** Returns the decompressed bytes of an asset: from the cache when intact, else downloaded, verified and stored. */
	private async obtain(
		id: string,
		asset: string,
		expectedBytes: number,
		expectedSha256: string,
		onProgress?: (p: InstallProgress) => void,
		signal?: AbortSignal,
	): Promise<StoredAsset> {
		const cached = await this.store.get(id);
		if (cached && cached.sha256 === expectedSha256 && cached.bytes.byteLength > 0) {
			const ok = await sha256Hex(cached.bytes) === cached.storedSha256;
			if (ok) return cached;
			await this.store.delete(id);
		}
		const url = this.assetUrl(asset);
		const report = (receivedBytes: number, totalBytes: number | null) => onProgress?.({ phase: "downloading", receivedBytes, totalBytes });
		let lastError: unknown;
		for (let attempt = 0; attempt < 2; attempt++) {
			try {
				const gz = await downloadBytes(url, { onProgress: report, signal, expectedBytes, expectedSha256 });
				onProgress?.({ phase: "verifying", receivedBytes: gz.byteLength, totalBytes: gz.byteLength });
				await verifyDownload(gz, { expectedBytes, expectedSha256 });
				onProgress?.({ phase: "storing", receivedBytes: gz.byteLength, totalBytes: gz.byteLength });
				const bytes = await gunzipBytes(gz);
				const storedSha256 = await sha256Hex(bytes);
				const record: StoredAsset = { id, sha256: expectedSha256, storedSha256, bytes, storedAt: Date.now(), sourceUrl: url };
				await this.store.put(record);
				return record;
			} catch (e) {
				lastError = e;
				if (e instanceof DownloadError && (e.code === "CANCELLED" || e.code === "CHECKSUM")) throw new ModelManagerError(e.message, e);
				if (signal?.aborted) throw new ModelManagerError("Download cancelled", e);
				// network error: one retry
			}
		}
		throw new ModelManagerError(
			`Could not download ${asset}: ${lastError instanceof Error ? lastError.message : String(lastError)}. Check your connection, or set a mirror URL in Settings → Advanced.`,
			lastError,
		);
	}
}

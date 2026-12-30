/**
 * Local cache for model files (ADR-0003): IndexedDB, holding the DECOMPRESSED bytes so loading a pack needs no
 * gunzip step. Every record carries the pinned SHA-256 of the downloaded file plus a SHA-256 of the stored
 * bytes, so a truncated or evicted record is detected and re-downloaded instead of loaded. Models never go into
 * the vault's note folders (that would bloat sync); this cache is app storage.
 *
 * The database can disappear (a WebView may evict storage under pressure); the model manager treats "missing or
 * corrupt" uniformly: download again. Nothing else is lost because the catalog is part of the plugin.
 */
export interface StoredAsset {
	/** catalog asset id, e.g. "pack:en-ru-uk", "vad", "lid", "para" */
	id: string;
	/** SHA-256 of the file as downloaded (the catalog's value). */
	sha256: string;
	/** SHA-256 of the decompressed bytes actually stored. */
	storedSha256: string;
	bytes: ArrayBuffer;
	storedAt: number;
	sourceUrl: string;
}

export type StoredAssetMeta = Omit<StoredAsset, "bytes"> & { bytes: number };

export interface AssetStore {
	get(id: string): Promise<StoredAsset | null>;
	put(asset: StoredAsset): Promise<void>;
	delete(id: string): Promise<void>;
	list(): Promise<StoredAssetMeta[]>;
	/** Total bytes stored. */
	usage(): Promise<number>;
	clear(): Promise<void>;
	close(): void;
}

const DB_NAME = "tinyasr-dictation";
	const DB_VERSION = 1;
	const STORE = "assets";

export class IndexedDbAssetStore implements AssetStore {
	private db: IDBDatabase | null = null;
	private opening: Promise<IDBDatabase> | null = null;

	private open(): Promise<IDBDatabase> {
		if (this.db) return Promise.resolve(this.db);
		if (this.opening) return this.opening;
		this.opening = new Promise<IDBDatabase>((resolve, reject) => {
			if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB is not available"));
			const req = indexedDB.open(DB_NAME, DB_VERSION);
			req.onupgradeneeded = () => {
				const db = req.result;
				if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
			};
			req.onsuccess = () => {
				this.db = req.result;
				this.db.onversionchange = () => { this.db?.close(); this.db = null; };
				resolve(this.db);
			};
			req.onerror = () => reject(req.error ?? new Error("could not open the model cache"));
			req.onblocked = () => reject(new Error("the model cache is blocked by another Obsidian window"));
		}).finally(() => { this.opening = null; });
		return this.opening;
	}

	private async tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
		const db = await this.open();
		return new Promise<T>((resolve, reject) => {
			const t = db.transaction(STORE, mode);
			const req = run(t.objectStore(STORE));
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => reject(req.error ?? new Error("model cache request failed"));
		});
	}

	async get(id: string): Promise<StoredAsset | null> {
		const r = await this.tx<StoredAsset | undefined>("readonly", s => s.get(id));
		return r ?? null;
	}

	async put(asset: StoredAsset): Promise<void> {
		await this.tx("readwrite", s => s.put(asset));
	}

	async delete(id: string): Promise<void> {
		await this.tx("readwrite", s => s.delete(id));
	}

	async list(): Promise<StoredAssetMeta[]> {
		const all = await this.tx<StoredAsset[]>("readonly", s => s.getAll());
		return all.map(({ bytes, ...meta }) => ({ ...meta, bytes: bytes.byteLength }));
	}

	async usage(): Promise<number> {
		const all = await this.tx<StoredAsset[]>("readonly", s => s.getAll());
		return all.reduce((n, a) => n + a.bytes.byteLength, 0);
	}

	async clear(): Promise<void> {
		await this.tx("readwrite", s => s.clear());
	}

	close(): void {
		this.db?.close();
		this.db = null;
	}
}

/** In-memory store for tests and for hosts without IndexedDB (the plugin warns that models re-download). */
export class MemoryAssetStore implements AssetStore {
	private map = new Map<string, StoredAsset>();
	async get(id: string): Promise<StoredAsset | null> {
		const a = this.map.get(id);
		return a ? { ...a, bytes: a.bytes.slice(0) } : null;
	}
	async put(asset: StoredAsset): Promise<void> {
		this.map.set(asset.id, { ...asset, bytes: asset.bytes.slice(0) });
	}
	async delete(id: string): Promise<void> {
		this.map.delete(id);
	}
	async list(): Promise<StoredAssetMeta[]> {
		return [...this.map.values()].map(({ bytes, ...meta }) => ({ ...meta, bytes: bytes.byteLength }));
	}
	async usage(): Promise<number> {
		return [...this.map.values()].reduce((n, a) => n + a.bytes.byteLength, 0);
	}
	async clear(): Promise<void> {
		this.map.clear();
	}
	close(): void {
		this.map.clear();
	}
}

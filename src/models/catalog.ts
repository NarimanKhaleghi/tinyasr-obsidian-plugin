/**
 * The versioned model catalog and the language bookkeeping built on it.
 *
 * `model-catalog.json` is GENERATED (scripts/generate-model-catalog.mjs) from the engine's own API at the pinned
 * commit; nothing here hardcodes how many languages exist. Three different sets are kept apart on purpose:
 *   1. ASR codes   — what the recognizer packs can transcribe (tinyasr_lang), e.g. "fa", "uz-Cyrl", "no-Bokmål"
 *   2. tinylid codes — what the language identifier can detect (tinylid_language), e.g. "fa", "uz", "no", "other"
 *   3. the mapping between them — "uz" → "uz-Latn" (or the script the user prefers), "ca" → nothing (no pack has it)
 */
import catalogJson from "@/data/model-catalog.json";
import namesJson from "@/data/language-names.json";

export interface CatalogLanguage {
	code: string;
}

export interface CatalogModel {
	modelId: string;
	asset: string;
	sha256: string;
	compressedBytes: number;
	chunkMs: number;
	languages: CatalogLanguage[];
}

export interface ModelCatalog {
	schemaVersion: number;
	generatedAt: string;
	tinyAsrCommit: string;
	modelSnapshot: string;
	engineAbiVersion: number;
	upstreamBaseUrl: string;
	models: CatalogModel[];
	auxiliary: {
		vad: AssetRef & { id: string };
		lid: AssetRef & { id: string; languages: string[] };
		para: AssetRef & { id: string };
	};
	runtime: { wasm: AssetRef; wasmRelaxed: AssetRef };
	stats: { modelCount: number; asrLanguageCount: number; lidLanguageCount: number; lidOnlyCodes: string[] };
}

export interface AssetRef {
	asset: string;
	sha256: string;
	bytes: number;
}

export interface LanguageName {
	name: string;
	nativeName: string;
	note?: string;
}

export const CATALOG = catalogJson as unknown as ModelCatalog;
export const LANGUAGE_NAMES = namesJson as Record<string, LanguageName>;

/** Every ASR code the pinned catalog offers, sorted. */
export function allAsrCodes(): string[] {
	return [...new Set(CATALOG.models.flatMap(m => m.languages.map(l => l.code)))].sort();
}

export function packById(modelId: string): CatalogModel | undefined {
	return CATALOG.models.find(m => m.modelId === modelId);
}

/** All ASR codes in the engine's own pack order (first pack first); the order decides defaults such as "uz" → "uz-Latn". */
function asrCodesInPackOrder(): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const m of CATALOG.models) for (const l of m.languages) if (!seen.has(l.code)) { seen.add(l.code); out.push(l.code); }
	return out;
}

/**
 * Case-insensitive match of a user-facing code against the catalog. Also accepts a regional tag on a base language
 * ("fa-IR" → "fa") and a script-less base of a catalog variant ("uz" → the engine's first variant, "uz-Latn").
 */
export function normalizeAsrCode(input: string): string | undefined {
	const wanted = input.trim().toLowerCase();
	if (!wanted) return undefined;
	const codes = asrCodesInPackOrder();
	const exact = codes.find(c => c.toLowerCase() === wanted);
	if (exact) return exact;
	const base = wanted.split("-")[0];
	const baseHit = codes.find(c => c.toLowerCase() === base);
	if (baseHit) return baseHit;
	return codes.find(c => c.toLowerCase().startsWith(base + "-"));
}

/** Packs that can transcribe `code`, smallest download first. */
export function packsForLanguage(code: string): CatalogModel[] {
	const norm = normalizeAsrCode(code);
	if (!norm) return [];
	const lower = norm.toLowerCase();
	const base = lower.split("-")[0];
	return CATALOG.models
		.filter(m => m.languages.some(l => {
			const lc = l.code.toLowerCase();
			return lc === lower || (lower === base && lc.startsWith(base + "-"));
		}))
		.sort((a, b) => a.compressedBytes - b.compressedBytes);
}

/** The default pack for a language: the smallest download that has it. Users can pick another in the model manager. */
export function defaultPackFor(code: string): CatalogModel | undefined {
	return packsForLanguage(code)[0];
}

/** Codes the language identifier knows that NO pack can transcribe (e.g. "ca", "sw"); "other" is LID's none-of-the-above. */
export function lidUntranscribableCodes(): string[] {
	return CATALOG.stats.lidOnlyCodes.filter(c => c !== "other" && !normalizeAsrCode(c));
}

/**
 * Maps a tinylid answer to an ASR code among the installed packs. A base code ("uz", "no", "zh") becomes the
 * user's preferred variant when that variant is installed, else the first installed variant. Returns null when
 * no installed pack can serve the language.
 */
export function mapLidToAsr(
	lidCode: string,
	installedPackIds: readonly string[],
	preferredVariants: Readonly<Record<string, string>> = {},
): string | null {
	if (!lidCode || lidCode === "other") return null;
	const installed = installedPackIds.map(packById).filter((m): m is CatalogModel => !!m);
	const codes = (m: CatalogModel) => m.languages.map(l => l.code);
	const lower = lidCode.toLowerCase();
	const base = lower.split("-")[0];
	const preferred = preferredVariants[base];
	for (const m of installed) {
		const hit = codes(m).find(c => c.toLowerCase() === lower);
		if (hit) return hit;
	}
	if (preferred) {
		const pref = preferred.toLowerCase();
		for (const m of installed) {
			const hit = codes(m).find(c => c.toLowerCase() === pref);
			if (hit) return hit;
		}
	}
	for (const m of installed) {
		const hit = codes(m).find(c => c.toLowerCase().startsWith(base + "-"));
		if (hit) return hit;
	}
	return null;
}

/**
 * The candidate list for tinylid_detect: one spelling per language among the installed packs, the user's preferred
 * script first (tinylid returns the first listed of several that sound alike).
 */
export function lidCandidates(installedPackIds: readonly string[], preferredVariants: Readonly<Record<string, string>> = {}): string[] {
	const installed = installedPackIds.map(packById).filter((m): m is CatalogModel => !!m);
	const all = [...new Set(installed.flatMap(m => m.languages.map(l => l.code)))];
	const byBase = new Map<string, string[]>();
	for (const c of all) {
		const base = c.toLowerCase().split("-")[0];
		const list = byBase.get(base) ?? [];
		list.push(c);
		byBase.set(base, list);
	}
	const out: string[] = [];
	for (const [base, list] of byBase) {
		const pref = preferredVariants[base]?.toLowerCase();
		const first = pref ? list.find(c => c.toLowerCase() === pref) : undefined;
		// LID knows base codes ("uz", "zh", "no", "ku" → variants); ASR-only spellings are still accepted as candidates
		out.push(first ?? list[0]);
		if (list.length > 1) out.push(...list.filter(c => c !== (first ?? list[0])));
	}
	return out;
}

/** Display name in English and the language itself. */
export function languageDisplayName(code: string): LanguageName {
	return LANGUAGE_NAMES[code] ?? { name: code, nativeName: code };
}

/** Short label like "Persian (فارسی) — fa". */
export function languageLabel(code: string): string {
	const n = languageDisplayName(code);
	return n.nativeName && n.nativeName !== n.name ? `${n.name} (${n.nativeName}) — ${code}` : `${n.name} — ${code}`;
}

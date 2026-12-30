import { describe, expect, it } from "vitest";
import {
	allAsrCodes,
	CATALOG,
	defaultPackFor,
	languageDisplayName,
	lidCandidates,
	lidUntranscribableCodes,
	mapLidToAsr,
	normalizeAsrCode,
	packsForLanguage,
	packById,
	LANGUAGE_NAMES,
} from "@/models/catalog";
import pins from "@/data/pins.json";

const SHA256 = /^[0-9a-f]{64}$/;

describe("model catalog (generated from the engine API)", () => {
	it("is pinned to the same commit as pins.json and has the expected ABI", () => {
		expect(CATALOG.tinyAsrCommit).toBe(pins.tinyAsrCommit);
		expect(CATALOG.engineAbiVersion).toBe(pins.engineAbiVersion);
		expect(CATALOG.upstreamBaseUrl).toBe(`${pins.upstreamRawBase}/${pins.tinyAsrCommit}/`);
	});

	it("has 64-hex sha256 and a positive size for every pack and auxiliary asset", () => {
		for (const m of CATALOG.models) {
			expect(m.sha256).toMatch(SHA256);
			expect(m.compressedBytes).toBeGreaterThan(1_000_000);
			expect(m.languages.length).toBeGreaterThan(0);
			expect(m.asset).toBe(`models/${m.modelId}.tzf.gz`);
		}
		for (const a of [CATALOG.auxiliary.vad, CATALOG.auxiliary.lid, CATALOG.auxiliary.para]) {
			expect(a.sha256).toMatch(SHA256);
			expect(a.bytes).toBeGreaterThan(0);
		}
	});

	it("has unique model ids and unique language codes within each pack", () => {
		const ids = CATALOG.models.map(m => m.modelId);
		expect(new Set(ids).size).toBe(ids.length);
		for (const m of CATALOG.models) {
			const codes = m.languages.map(l => l.code);
			expect(new Set(codes).size).toBe(codes.length);
		}
	});

	it("every ASR code has an English and a native display name", () => {
		const codes = allAsrCodes();
		expect(codes.length).toBe(CATALOG.stats.asrLanguageCount);
		for (const c of codes) {
			expect(LANGUAGE_NAMES[c], `missing name for ${c}`).toBeTruthy();
			expect(LANGUAGE_NAMES[c]!.name.length).toBeGreaterThan(0);
			expect(LANGUAGE_NAMES[c]!.nativeName.length).toBeGreaterThan(0);
		}
	});

	it("does not claim a fixed language count: ASR and tinylid sets differ and are recorded separately", () => {
		expect(CATALOG.stats.lidLanguageCount).toBe(CATALOG.auxiliary.lid.languages.length);
		expect(CATALOG.stats.asrLanguageCount).not.toBe(CATALOG.stats.lidLanguageCount);
		// tinylid-only codes are NOT silently mapped to ASR
		expect(lidUntranscribableCodes()).toEqual(expect.arrayContaining(["ca", "ne", "sw", "tl"]));
		for (const c of lidUntranscribableCodes()) expect(normalizeAsrCode(c)).toBeUndefined();
	});

	it("pins the wasm hashes it embeds", () => {
		expect(CATALOG.runtime.wasm.sha256).toBe(pins.assets["web/tinyasr.wasm"].sha256);
		expect(CATALOG.runtime.wasmRelaxed.sha256).toBe(pins.assets["web/tinyasr-relaxed.wasm"].sha256);
	});
});

describe("language resolution", () => {
	it("normalizes case and regional tags", () => {
		expect(normalizeAsrCode("FA")).toBe("fa");
		expect(normalizeAsrCode("fa-IR")).toBe("fa");
		expect(normalizeAsrCode("en-US")).toBe("en");
		expect(normalizeAsrCode("uz")).toBe("uz-Latn");
		expect(normalizeAsrCode("zh")).toBe("zh-Hans");
		expect(normalizeAsrCode("")).toBeUndefined();
		expect(normalizeAsrCode("xx")).toBeUndefined();
	});

	it("finds every pack that has a language, smallest first", () => {
		const fa = packsForLanguage("fa").map(m => m.modelId);
		expect(fa).toContain("fa");
		expect(fa).toContain("en-fa");
		const sizes = packsForLanguage("fa").map(m => m.compressedBytes);
		expect([...sizes].sort((a, b) => a - b)).toEqual(sizes);
		expect(defaultPackFor("fa")!.modelId).toBe("en-fa");
	});

	it("Persian has a dedicated pack and an English+Persian pack", () => {
		expect(packById("fa")!.languages.map(l => l.code)).toEqual(["fa"]);
		expect(packById("en-fa")!.languages.map(l => l.code)).toEqual(["en", "fa"]);
	});
});

describe("tinylid → ASR mapping", () => {
	const installed = ["en-ru-uk", "fa", "uz", "nl-sv-no-da-is-af", "zh", "bg-sr-hr-bs-sl-mk"];

	it("maps exact codes", () => {
		expect(mapLidToAsr("fa", installed)).toBe("fa");
		expect(mapLidToAsr("en", installed)).toBe("en");
	});

	it("maps a base language to the first installed variant, or the preferred one", () => {
		expect(mapLidToAsr("uz", installed)).toBe("uz-Latn");
		expect(mapLidToAsr("uz", installed, { uz: "uz-Cyrl" })).toBe("uz-Cyrl");
		expect(mapLidToAsr("zh", installed)).toBe("zh-Hans");
		expect(mapLidToAsr("zh", installed, { zh: "zh-Hant" })).toBe("zh-Hant");
		expect(mapLidToAsr("no", installed)).toBe("no-Bokmål");
	});

	it("refuses languages no installed pack can transcribe", () => {
		expect(mapLidToAsr("ca", installed)).toBeNull();
		expect(mapLidToAsr("other", installed)).toBeNull();
		expect(mapLidToAsr("", installed)).toBeNull();
		expect(mapLidToAsr("fr", installed)).toBeNull();
	});

	it("builds candidate lists with one preferred spelling per language first", () => {
		const c = lidCandidates(["uz", "ku"], { uz: "uz-Cyrl" });
		expect(c.indexOf("uz-Cyrl")).toBeLessThan(c.indexOf("uz-Latn"));
		expect(c).toContain("ku-Kurmanji");
		expect(c).toContain("ku-Sorani");
		// a pack's language is listed once per spelling
		expect(new Set(c).size).toBe(c.length);
	});

	it("labels languages with English and native names", () => {
		expect(languageDisplayName("fa")).toEqual({ name: "Persian", nativeName: "فارسی" });
		expect(languageDisplayName("ar-Levantine").name).toBe("Levantine Arabic");
	});
});

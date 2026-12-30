import { describe, expect, it } from "vitest";
import { defaultPackFor, normalizeAsrCode, packsForLanguage } from "@/models/catalog";
import { DEFAULT_SETTINGS, migrateSettings } from "@/settings/settings";

describe("settings migration", () => {
	it("fills in new fields and keeps existing values", () => {
		const s = migrateSettings({ languageCode: "fa-IR", languageMode: "manual" });
		expect(s.languageCode).toBe("fa");
		expect(s.dictationControl).toBe("both");
		expect(typeof s.fallbackLanguageCode).toBe("string");
		expect(s.fallbackLanguageCode.length).toBeGreaterThan(0);
	});

	it("repairs an invalid dictation control value", () => {
		const s = migrateSettings({ dictationControl: "nonsense" as never });
		expect(s.dictationControl).toBe(DEFAULT_SETTINGS.dictationControl);
	});

	it("keeps an explicit dictation control value", () => {
		expect(migrateSettings({ dictationControl: "statusBar" }).dictationControl).toBe("statusBar");
	});

	it("adds input, device and live-insert defaults for older data", () => {
		const s = migrateSettings({ schemaVersion: 1, languageCode: "fa" });
		expect(s.schemaVersion).toBe(2);
		expect(s.inputSource).toBe("microphone");
		expect(s.microphoneDeviceId).toBe("");
		expect(s.systemAudioDeviceId).toBe("");
		expect(s.liveInsert).toBe(true);
	});

	it("keeps explicit input settings and repairs invalid ones", () => {
		const kept = migrateSettings({ inputSource: "system", systemAudioDeviceId: "monitor-1", microphoneDeviceId: "mic-2", liveInsert: false });
		expect(kept.inputSource).toBe("system");
		expect(kept.systemAudioDeviceId).toBe("monitor-1");
		expect(kept.microphoneDeviceId).toBe("mic-2");
		expect(kept.liveInsert).toBe(false);
		const repaired = migrateSettings({ inputSource: "bluetooth" as never, liveInsert: "yes" as never, microphoneDeviceId: 5 as never });
		expect(repaired.inputSource).toBe("microphone");
		expect(repaired.liveInsert).toBe(true);
		expect(repaired.microphoneDeviceId).toBe("");
	});
});

describe("Persian catalog coverage", () => {
	it("normalises regional tags and offers the en-fa and fa packs", () => {
		expect(normalizeAsrCode("fa-IR")).toBe("fa");
		const packs = packsForLanguage("fa").map(p => p.modelId);
		expect(packs).toContain("en-fa");
		expect(packs).toContain("fa");
		expect(defaultPackFor("fa")?.modelId).toBe("en-fa");
	});
});

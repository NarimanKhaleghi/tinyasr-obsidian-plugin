/**
 * User settings. Two levels (spec §7): everything a dictation user needs, and an "Advanced" section that is
 * collapsed by default. Defaults never require the user to understand beams, VAD or WebAssembly.
 */
import { defaultPackFor, normalizeAsrCode } from "@/models/catalog";
import type { ContextBias } from "@/engine/engine-core";

export type LanguageMode = "manual" | "auto";
export type InsertMode = "cursor" | "end" | "clipboard" | "newNote";
export type MicProcessing = "raw" | "browser";
export type DictationControl = "ribbon" | "statusBar" | "both" | "commandsOnly";
export type InputSource = "microphone" | "system";

export interface TinyAsrSettings {
	/** Settings schema version, for migrations. */
	schemaVersion: number;

	languageMode: LanguageMode;
	languageCode: string;
	/** Base language → preferred script variant, e.g. { "uz": "uz-Latn", "zh": "zh-Hans" }. */
	preferredVariants: Record<string, string>;
	/** Used by automatic mode when the identifier is not confident. */
	fallbackLanguageCode: string;
	/** 0..1; below this, automatic mode asks / falls back instead of guessing. */
	lidConfidenceThreshold: number;
	/** language code → pack id the user chose (default: the smallest pack with the language). */
	packChoice: Record<string, string>;
	insertMode: InsertMode;
	/** Which input the main dictation button / hotkey uses: the microphone or system playback audio. */
	inputSource: InputSource;
	/** "": system default microphone; otherwise a MediaDeviceInfo deviceId. */
	microphoneDeviceId: string;
	/** "": screen/tab share dialog (getDisplayMedia); otherwise a loopback/monitor audio input deviceId. */
	systemAudioDeviceId: string;
	/** Write committed text into the active note while speaking, instead of waiting for the review window. */
	liveInsert: boolean;
	/** Where the one-click start/stop control appears (commands/hotkeys always work). */
	dictationControl: DictationControl;
	newNoteNameTemplate: string;
	newNoteFolder: string;
	showPreviewAfterStop: boolean;
	/** 1 = greedy (fastest), 4 = library default beam (slower, slightly more accurate on files). */
	beam: 1 | 4;
	paragraphs: boolean;
	micProcessing: MicProcessing;
	/** Show word timestamps per segment (file transcription; the data comes from the engine). */
	timestamps: boolean;
	contextBias: { enabled: boolean; phrases: string; useNoteTitle: boolean };
	keepRecordingsInVault: boolean;
	recordingsFolder: string;
	/** Advanced: mirror for the pinned model files. Empty = the upstream commit URL. */
	downloadBaseUrl: string;
	/** Advanced: seconds of a file that may be decoded at once (RAM guard). */
	maxFileMinutes: number;
	/** Advanced: let the engine run on the main thread without trying a Worker first. */
	disableWorker: boolean;
	diagnosticsSeen: boolean;
}

export const DEFAULT_SETTINGS: TinyAsrSettings = {
	schemaVersion: 1,
	languageMode: "manual",
	languageCode: guessLanguage(),
	preferredVariants: { uz: "uz-Latn", zh: "zh-Hans", no: "no-Bokmål", ku: "ku-Kurmanji" },
	fallbackLanguageCode: guessLanguage(),
	lidConfidenceThreshold: 0.6,
	packChoice: {},
	insertMode: "cursor",
	inputSource: "microphone",
	microphoneDeviceId: "",
	systemAudioDeviceId: "",
	liveInsert: true,
	dictationControl: "both",
	newNoteNameTemplate: "Dictation {{date}}",
	newNoteFolder: "",
	showPreviewAfterStop: true,
	beam: 1,
	paragraphs: true,
	micProcessing: "raw",
	timestamps: false,
	contextBias: { enabled: false, phrases: "", useNoteTitle: false },
	keepRecordingsInVault: false,
	recordingsFolder: "TinyASR recordings",
	downloadBaseUrl: "",
	maxFileMinutes: 120,
	disableWorker: false,
	diagnosticsSeen: false,
};

/** The Obsidian UI language, if the catalog has it; else English. */
function guessLanguage(): string {
	try {
		const lang = (typeof localStorage !== "undefined" && localStorage.getItem("language")) || (typeof navigator !== "undefined" && navigator.language) || "en";
		const base = lang.split("-")[0] || "en";
		return normalizeAsrCode(base) ?? "en";
	} catch {
		return "en";
	}
}

/** Fills in fields added after a settings file was written and repairs invalid values. */
export function migrateSettings(raw: Partial<TinyAsrSettings> | undefined): TinyAsrSettings {
	const s: TinyAsrSettings = { ...DEFAULT_SETTINGS, ...(raw ?? {}), contextBias: { ...DEFAULT_SETTINGS.contextBias, ...(raw?.contextBias ?? {}) } };
	s.preferredVariants = { ...DEFAULT_SETTINGS.preferredVariants, ...(raw?.preferredVariants ?? {}) };
	s.packChoice = { ...(raw?.packChoice ?? {}) };
	if (s.languageMode !== "auto" && s.languageMode !== "manual") s.languageMode = "manual";
	if (!["cursor", "end", "clipboard", "newNote"].includes(s.insertMode)) s.insertMode = "cursor";
	if (s.inputSource !== "system" && s.inputSource !== "microphone") s.inputSource = "microphone";
	if (typeof s.microphoneDeviceId !== "string") s.microphoneDeviceId = "";
	if (typeof s.systemAudioDeviceId !== "string") s.systemAudioDeviceId = "";
	if (typeof s.liveInsert !== "boolean") s.liveInsert = DEFAULT_SETTINGS.liveInsert;
	if (!["ribbon", "statusBar", "both", "commandsOnly"].includes(s.dictationControl)) s.dictationControl = "both";
	if (s.beam !== 1 && s.beam !== 4) s.beam = 1;
	s.languageCode = normalizeAsrCode(s.languageCode) ?? DEFAULT_SETTINGS.languageCode;
	s.fallbackLanguageCode = normalizeAsrCode(s.fallbackLanguageCode) ?? s.languageCode;
	s.lidConfidenceThreshold = Math.min(1, Math.max(0, Number(s.lidConfidenceThreshold) || 0));
	s.maxFileMinutes = Math.min(24 * 60, Math.max(1, Number(s.maxFileMinutes) || DEFAULT_SETTINGS.maxFileMinutes));
	s.schemaVersion = 2;
	return s;
}

/** The pack a language should be transcribed with: the user's choice, else the smallest pack that has it. */
export function choosePack(settings: TinyAsrSettings, languageCode: string): string | undefined {
	const code = normalizeAsrCode(languageCode);
	if (!code) return undefined;
	return settings.packChoice[code] ?? defaultPackFor(code)?.modelId;
}

export function contextBiasFromSettings(settings: TinyAsrSettings, noteTitle: string | null): ContextBias {
	if (!settings.contextBias.enabled) return {};
	const phrases = settings.contextBias.phrases.split(/\r?\n|,|;/).map(s => s.trim()).filter(Boolean).join(", ");
	return {
		title: settings.contextBias.useNoteTitle ? noteTitle : null,
		description: phrases || null,
	};
}

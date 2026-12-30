/**
 * TinyASR Dictation for Obsidian — plugin shell (spec §8.3 A).
 *
 * Lifecycle: onload → settings, engine host (Worker, or main thread), model manager, controller, commands, Ribbon,
 * settings tab. onunload → stop capture, dispose the engine, close the store, remove UI. No Node/Electron API is
 * used anywhere in this plugin (it installs on mobile: isDesktopOnly = false).
 */
import { encodeWav16 } from "@/audio/wav";
import { DictationController, type DictationTarget } from "@/application/controller";
import { insertTranscript } from "@/markdown/inserter";
import { CATALOG } from "@/models/catalog";
import { IndexedDbAssetStore } from "@/models/storage";
import { ModelManager, type InstallProgress } from "@/models/model-manager";
import { migrateSettings, type InsertMode, type TinyAsrSettings } from "@/settings/settings";
import { TinyAsrSettingTab } from "@/settings/settings-tab";
import { DictationModal } from "@/ui/dictation-modal";
import { InstallProgressModal, formatInstallProgress } from "@/ui/install-progress-modal";
import { ModelManagerModal } from "@/ui/model-manager-modal";
import { RecordingIndicator } from "@/ui/recording-indicator";
import { detectCapabilities, type PlatformCapabilities } from "@/platform/platform";
import { createEngineHost, type EngineHost } from "@/worker/worker-client";
import { ENGINE_WORKER_SOURCE } from "@/generated/worker-source";
import { TINYASR_WASM_PLAIN_B64, TINYASR_WASM_RELAXED_B64 } from "@/generated/wasm-base64";
import { MarkdownView, Notice, Plugin, TFile, normalizePath } from "obsidian";

class TinyAsrPlugin extends Plugin {
	override settings!: TinyAsrSettings;
	capabilities!: PlatformCapabilities;
	engine: EngineHost | null = null;
	models!: ModelManager;
	controller!: DictationController;
	readonly pinnedCommit = CATALOG.tinyAsrCommit;
	lastWorkerFallback: string | null = null;
	private store: IndexedDbAssetStore | null = null;
	private indicator = new RecordingIndicator();
	private installModal: InstallProgressModal | null = null;
	private installAbort: AbortController | null = null;
	private dictationModal: DictationModal | null = null;

	override async onload(): Promise<void> {
		const loaded = await this.loadData();
		this.settings = migrateSettings(loaded && typeof loaded === "object" ? (loaded as Partial<TinyAsrSettings>) : undefined);
		this.capabilities = detectCapabilities();

		// ---- engine host: Worker first, inline fallback (ADR-0001)
		// A failure here must not prevent the plugin from loading: the user still needs Settings and the model
		// manager to see what is wrong and retry.
		try {
			await this.startEngine();
		} catch (e) {
			const reason = e instanceof Error ? e.message : String(e);
			console.error("[TinyASR] engine failed to start", e);
			this.engine = null;
			new Notice(`TinyASR: the speech engine could not start (${reason}). Open Settings → TinyASR and check Diagnostics.`, 12000);
		}
		if (!this.capabilities.indexedDb) new Notice("TinyASR: this device has no IndexedDB; models will be downloaded again on every restart.", 10000);
		if (!this.capabilities.wasmSimd) new Notice("TinyASR: this device's WebAssembly has no SIMD support; speech recognition may not work here.", 10000);

		// ---- model manager
		this.store = new IndexedDbAssetStore();
		this.models = new ModelManager(this.store, this.engine!, () => this.settings.downloadBaseUrl || CATALOG.upstreamBaseUrl);

		// ---- controller
		this.controller = new DictationController({
			settings: () => this.settings,
			host: () => this.engine,
			models: () => this.models,
			onInstallProgress: p => this.showInstallProgress(p),
			installSignal: () => this.installAbort?.signal,
			captureTarget: () => this.captureTarget(),
			saveRecording: samples => this.saveRecording(samples),
		});
		this.controller.subscribe(s => {
			if (s.state === "recording") this.indicator.show(() => void this.controller.stop(), s.source === "system" ? "System audio" : "Recording");
			else if (s.state !== "finalizing") this.indicator.hide();
			if (s.state === "preview") this.showPreview();
			if (s.error) this.hideInstallProgress();
		});

		this.registerCommands();
		this.addRibbonIcon("mic", "TinyASR: start dictation", () => void this.controller.startMicrophone("microphone"));
		this.addSettingTab(new TinyAsrSettingTab(this.app, this));
		this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
			if (file instanceof TFile && /\.(wav|mp3|m4a|aac|ogg|opus|webm|flac)$/i.test(file.name)) {
				menu.addItem(i => i.setTitle("Transcribe with TinyASR").setIcon("mic").onClick(() => void this.transcribeVaultFile(file)));
			}
		}));
	}

	override onunload(): void {
		this.indicator.hide();
		void this.controller?.cancel();
		this.installModal?.close();
		this.dictationModal?.close();
		void this.engine?.dispose();
		this.engine = null;
		this.store?.close();
	}

	// ------------------------------------------------------------------ engine

	async startEngine(): Promise<void> {
		this.engine?.dispose().catch(() => undefined);
		this.engine = null;
		if (this.models) this.models.markAllUnloaded();
		this.engine = await createEngineHost({
			workerSource: this.settings.disableWorker ? "" : ENGINE_WORKER_SOURCE,
			wasmRelaxedB64: TINYASR_WASM_RELAXED_B64,
			wasmPlainB64: TINYASR_WASM_PLAIN_B64,
			onFallback: reason => {
				this.lastWorkerFallback = reason;
				console.warn(`[TinyASR] running the engine on the main thread: ${reason}`);
			},
		});
		this.models?.markAllUnloaded();
	}

	async restartEngine(): Promise<void> {
		new Notice("TinyASR: restarting the engine…");
		await this.controller.cancel();
		await this.startEngine();
		new Notice("TinyASR: engine restarted");
	}

	// ------------------------------------------------------------------ commands

	private registerCommands(): void {
		const c = this.controller;
		this.addCommand({ id: "start-dictation", name: "Start dictation", icon: "mic", checkCallback: (checking: boolean) => {
			if (c.isBusy) return false;
			if (!checking) void c.startMicrophone("microphone");
			return true;
		} });
		this.addCommand({ id: "stop-dictation", name: "Stop dictation", icon: "square", checkCallback: (checking: boolean) => {
			if (!c.isBusy || c.state === "preparing") return false;
			if (!checking) void c.stop();
			return true;
		} });
		this.addCommand({ id: "cancel-transcription", name: "Cancel transcription", icon: "x", checkCallback: (checking: boolean) => {
			if (!c.isBusy) return false;
			if (!checking) void c.cancel().then(() => this.dictationModal?.close());
			return true;
		} });
		this.addCommand({ id: "transcribe-audio-file", name: "Transcribe audio file", icon: "file-audio", callback: () => void this.transcribePickedFile() });
		this.addCommand({ id: "transcribe-system-audio", name: "Transcribe system audio (experimental)", icon: "monitor", checkCallback: (checking: boolean) => {
			if (!this.capabilities.displayMedia || c.isBusy) return false;
			if (!checking) void c.startMicrophone("system");
			return true;
		} });
		this.addCommand({ id: "insert-last-transcript", name: "Insert last transcript", icon: "clipboard-paste", checkCallback: (checking: boolean) => {
			if (!this.lastTranscript) return false;
			if (!checking) void this.insertLastTranscript();
			return true;
		} });
		this.addCommand({ id: "open-model-manager", name: "Open TinyASR model manager", icon: "download", callback: () => this.openModelManager() });
		this.addCommand({ id: "show-dictation-window", name: "Show dictation window", icon: "window-maximize", checkCallback: (checking: boolean) => {
			if (c.state !== "recording" && c.state !== "preview" && c.state !== "transcribing") return false;
			if (!checking) this.showPreview();
			return true;
		} });
	}

	// ------------------------------------------------------------------ files

	async transcribeVaultFile(file: TFile): Promise<void> {
		const bytes = await this.app.vault.readBinary(file);
		await this.controller.transcribeBytes(bytes, file.name);
	}

	async transcribePickedFile(): Promise<void> {
		const { pickSystemFile } = await import("@/capture/file-capture");
		const picked = await pickSystemFile();
		if (picked) await this.controller.transcribeBytes(picked.bytes, picked.name);
	}

	private async saveRecording(samples: Float32Array): Promise<string | null> {
		const folder = normalizePath(this.settings.recordingsFolder.trim() || "TinyASR recordings");
		if (!this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder).catch(() => undefined);
		const stamp = new Date().toISOString().replace(/[:.]/g, "-");
		const path = normalizePath(`${folder}/Dictation ${stamp}.wav`);
		const file = await this.app.vault.createBinary(path, encodeWav16(samples, 16000));
		return file.path;
	}

	// ------------------------------------------------------------------ preview and insertion

	private lastTranscript: string | null = null;

	private captureTarget(): DictationTarget {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view?.file) return { file: null, path: null, cursor: null };
		return { file: view.file, path: view.file.path, cursor: view.editor.getCursor("from") };
	}

	private showPreview(): void {
		this.lastTranscript = this.controller.transcriptWithTimestamps();
		if (!this.settings.showPreviewAfterStop && this.controller.source !== "file") {
			void this.insert(this.lastTranscript, this.settings.insertMode, false).then(r => { if (r) new Notice(r); });
			return;
		}
		this.openDictationWindow();
	}

	openDictationWindow(): void {
		if (this.dictationModal) return;
		this.dictationModal = new DictationModal(this.app, this.controller, {
			settings: () => this.settings,
			insert: (text, mode, useCurrentNote) => this.insert(text, mode, useCurrentNote),
			targetDescription: () => this.controller.target.path ?? "(no note was open)",
			targetIsOpen: () => {
				const t = this.controller.target;
				if (!t.path) return false;
				const v = this.app.workspace.getActiveViewOfType(MarkdownView);
				return !!v?.file && v.file.path === t.path;
			},
		});
		this.dictationModal.onClosed = () => {
			this.dictationModal = null;
		};
		this.dictationModal.open();
	}

	async insert(text: string, mode: InsertMode, useCurrentNote: boolean): Promise<string> {
		const s = this.settings;
		const t = this.controller.target;
		const current = this.captureTarget();
		const targetPath = useCurrentNote ? current.path : t.path;
		const targetCursor = useCurrentNote ? current.cursor : t.cursor;
		this.lastTranscript = text;
		const result = await insertTranscript(this.app, text, { mode, targetPath, targetCursor, newNoteName: s.newNoteNameTemplate, newNoteFolder: s.newNoteFolder }, f => {
			void this.app.workspace.getLeaf(false).openFile(f);
		});
		switch (result.kind) {
			case "cursor":
				return "Transcript inserted at the cursor";
			case "end":
				return "Transcript appended to the note";
			case "clipboard":
				return "Transcript copied to the clipboard";
			case "newNote":
				return `Created ${result.path}`;
			default:
				return "The note you started in is no longer open; nothing was inserted. Use “Insert last transcript” to place it.";
		}
	}

	private async insertLastTranscript(): Promise<void> {
		if (!this.lastTranscript) return;
		const r = await this.insert(this.lastTranscript, this.settings.insertMode, true);
		if (r) new Notice(r);
	}

	// ------------------------------------------------------------------ model manager UI

	openModelManager(): void {
		new ModelManagerModal(this.app, {
			settings: () => this.settings,
			models: () => this.models,
			saveSettings: () => this.saveSettings(),
			installPack: async packId => {
				await this.models.ensureVad();
				await this.models.ensurePack(packId, p => this.showInstallProgress(p), this.installAbort?.signal);
				this.hideInstallProgress();
			},
			deletePack: async packId => {
				await this.models.deletePack(packId);
			},
			installLid: async () => {
				await this.models.ensureLid(p => this.showInstallProgress(p));
				this.hideInstallProgress();
			},
			installPara: async () => {
				await this.models.ensureParagraphModel(p => this.showInstallProgress(p));
				this.hideInstallProgress();
			},
			refresh: async () => undefined,
		}).open();
	}

	private showInstallProgress(p: InstallProgress): void {
		if (p.phase === "done") {
			this.hideInstallProgress();
			return;
		}
		this.installAbort ??= new AbortController();
		if (!this.installModal) {
			this.installModal = new InstallProgressModal(this.app, formatInstallProgress);
			this.installModal.onCancelRequest = () => {
				this.installAbort?.abort();
				this.installAbort = new AbortController();
				new Notice("Download cancelled");
				this.hideInstallProgress();
			};
			this.installModal.open();
		}
		this.installModal.update(p, "Downloading speech model");
	}

	private hideInstallProgress(): void {
		window.setTimeout(() => {
			this.installModal?.close();
			this.installModal = null;
			this.installAbort = null;
		}, 400);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}

export default TinyAsrPlugin;
export type { TinyAsrPlugin };

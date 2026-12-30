/**
 * TinyASR Dictation for Obsidian — plugin shell (spec §8.3 A).
 *
 * Lifecycle: onload → settings, engine host (Worker, or main thread), model manager, controller, commands, Ribbon,
 * settings tab. onunload → stop capture, dispose the engine, close the store, remove UI. No Node/Electron API is
 * used anywhere in this plugin (it installs on mobile: isDesktopOnly = false).
 */
import { encodeWav16 } from "@/audio/wav";
import { DictationController, formatTime, type DictationTarget } from "@/application/controller";
import { MEDIA_FILE_EXTENSIONS } from "@/capture/file-capture";
import { insertTranscript, findMarkdownView, activeMarkdownView } from "@/markdown/inserter";
import { LiveInserter } from "@/markdown/live-inserter";
import { CATALOG } from "@/models/catalog";
import { IndexedDbAssetStore } from "@/models/storage";
import { ModelManager, type InstallProgress } from "@/models/model-manager";
import { migrateSettings, type InsertMode, type TinyAsrSettings } from "@/settings/settings";
import { TinyAsrSettingTab } from "@/settings/settings-tab";
import { DictationModal } from "@/ui/dictation-modal";
import { InstallProgressModal, formatInstallProgress } from "@/ui/install-progress-modal";
import { ModelManagerModal } from "@/ui/model-manager-modal";
import { TinyAsrPanelView, VIEW_TYPE_TINYASR } from "@/ui/panel-view";
import { RecordingIndicator } from "@/ui/recording-indicator";
import { detectCapabilities, type PlatformCapabilities } from "@/platform/platform";
import { createEngineHost, type EngineHost } from "@/worker/worker-client";
import { ENGINE_WORKER_SOURCE } from "@/generated/worker-source";
import { TINYASR_WASM_PLAIN_B64, TINYASR_WASM_RELAXED_B64 } from "@/generated/wasm-base64";
import { MarkdownView, Notice, Plugin, TFile, normalizePath } from "obsidian";

const MEDIA_EXT_RE = new RegExp(`\\.(${MEDIA_FILE_EXTENSIONS.join("|")})$`, "i");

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
	private ribbonEl: HTMLElement | null = null;
	private panelRibbonEl: HTMLElement | null = null;
	private statusBarEl: HTMLElement | null = null;
	private statusDotEl: HTMLElement | null = null;
	private statusLabelEl: HTMLElement | null = null;
	private installProgressText: string | null = null;
	private liveInserter: LiveInserter | null = null;
	private liveFailedNoticeShown = false;
	private handlingPreview = false;
	private lastMarkdownPath: string | null = null;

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

		// ---- model manager (engine may be unavailable; the getter keeps it recoverable via restart)
		this.store = new IndexedDbAssetStore();
		this.models = new ModelManager(this.store, () => this.engine, () => this.settings.downloadBaseUrl || CATALOG.upstreamBaseUrl);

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
			if (s.state === "recording") {
				this.indicator.show(() => void this.controller.stop(), s.source === "system" ? "System audio" : "Recording");
			} else if (s.state !== "finalizing") {
				this.indicator.hide();
			}

			// Live insertion: mirror committed text into the note while speaking.
			if (this.liveInserter && (s.state === "recording" || s.state === "finalizing" || s.state === "preview")) {
				const r = this.liveInserter.update(s.text);
				if (!r.ok && !this.liveFailedNoticeShown) {
					this.liveFailedNoticeShown = true;
					new Notice(
						r.reason === "edited"
							? "TinyASR: live insertion stopped because the note was edited. The full transcript will open for review when you stop."
							: "TinyASR: the target note was closed. The full transcript will open for review when you stop.",
						7000,
					);
				}
			}

			if (s.state === "preview" && !this.handlingPreview) {
				if (this.liveInserter?.alive) {
					const live = this.liveInserter;
					this.liveInserter = null;
					if (s.text.trim()) {
						// Committed text is already in the note: finish cleanly without a second insertion prompt.
						this.lastTranscript = this.controller.transcriptWithTimestamps();
						this.handlingPreview = true;
						window.setTimeout(() => {
							this.handlingPreview = false;
							if (this.controller.state === "preview") this.controller.dismissPreview();
						}, 0);
					} else {
						this.handlingPreview = true;
						window.setTimeout(() => {
							this.handlingPreview = false;
							if (this.controller.state === "preview") this.controller.dismissPreview();
							new Notice("TinyASR: no speech was recognized.");
						}, 0);
					}
					void live;
				} else {
					this.liveInserter = null;
					this.showPreview();
				}
			}
			if (s.state === "idle" && this.liveInserter && !this.handlingPreview) {
				// Stopped with an error or a reset before preview: keep any text already written, drop the live range.
				if (this.liveInserter.alive && this.liveInserter.text) this.lastTranscript = this.liveInserter.text;
				this.liveInserter = null;
				this.liveFailedNoticeShown = false;
			}
			if (s.error) this.hideInstallProgress();
			this.refreshStatusBar();
		});

		this.registerView(VIEW_TYPE_TINYASR, leaf => new TinyAsrPanelView(leaf, this));
		this.registerCommands();
		this.ribbonEl = this.addRibbonIcon("mic", "TinyASR: start / stop dictation", () => void this.toggleDictation());
		this.panelRibbonEl = this.addRibbonIcon("audio-lines", "TinyASR: open panel", () => void this.activatePanel());
		const initialView = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (initialView?.file) this.lastMarkdownPath = initialView.file.path;
		this.registerEvent(this.app.workspace.on("active-leaf-change", () => {
			const v = this.app.workspace.activeLeaf?.view;
			if (v instanceof MarkdownView && v.file) this.lastMarkdownPath = v.file.path;
		}));
		this.registerEvent(this.app.workspace.on("file-open", file => {
			if (file && file.path.endsWith(".md")) this.lastMarkdownPath = file.path;
		}));
		this.statusBarEl = this.addStatusBarItem();
		this.statusBarEl.addClass("tinyasr-status-bar");
		this.statusBarEl.setAttribute("role", "button");
		this.statusBarEl.setAttribute("tabindex", "0");
		this.statusDotEl = this.statusBarEl.createSpan({ cls: "tinyasr-status-dot" });
		this.statusLabelEl = this.statusBarEl.createSpan({ cls: "tinyasr-status-label", text: "TinyASR: Ready" });
		this.statusBarEl.addEventListener("click", () => void this.onStatusBarClick());
		this.statusBarEl.addEventListener("keydown", e => {
			if (e.key === "Enter" || e.key === " ") {
				e.preventDefault();
				void this.onStatusBarClick();
			}
		});
		this.applyDictationControls();
		this.addSettingTab(new TinyAsrSettingTab(this.app, this));
		this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
			if (file instanceof TFile && MEDIA_EXT_RE.test(file.name)) {
				menu.addItem(i => i.setTitle("Transcribe with TinyASR").setIcon("mic").onClick(() => void this.transcribeVaultFile(file)));
			}
		}));
		this.registerEvent(this.app.workspace.on("editor-menu", menu => {
			menu.addItem(i => i.setTitle("TinyASR: start / stop dictation").setIcon("mic").onClick(() => void this.toggleDictation()));
			if (this.lastTranscript) {
				menu.addItem(i => i.setTitle("TinyASR: insert last transcript at cursor").setIcon("clipboard-paste").onClick(() => void this.insertLastTranscript()));
			}
		}));
	}

	override onunload(): void {
		this.indicator.hide();
		this.liveInserter?.remove();
		this.liveInserter = null;
		void this.controller?.cancel();
		this.installModal?.close();
		this.dictationModal?.close();
		this.statusBarEl?.remove();
		this.statusBarEl = null;
		this.panelRibbonEl?.remove();
		this.panelRibbonEl = null;
		this.app.workspace.detachLeavesOfType(VIEW_TYPE_TINYASR);
		void this.engine?.dispose();
		this.engine = null;
		this.store?.close();
	}

	// ------------------------------------------------------------------ panel and quick controls

	/** Opens (or reveals) the dedicated TinyASR tab, usually in the right sidebar. */
	async activatePanel(): Promise<void> {
		const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE_TINYASR)[0];
		if (existing) {
			await this.app.workspace.revealLeaf(existing);
			return;
		}
		const leaf = this.app.workspace.getRightLeaf(false) ?? this.app.workspace.getLeaf("tab");
		if (!leaf) {
			new Notice("TinyASR: could not open a panel in this workspace.");
			return;
		}
		await leaf.setViewState({ type: VIEW_TYPE_TINYASR, active: true });
		await this.app.workspace.revealLeaf(leaf);
	}

	/** The note the user is working in, even while focus is in the TinyASR sidebar tab. */
	activeMarkdownView(): MarkdownView | null {
		const active = this.app.workspace.activeLeaf?.view;
		if (active instanceof MarkdownView && active.file) return active;
		if (this.lastMarkdownPath) {
			const latched = findMarkdownView(this.app, this.lastMarkdownPath);
			if (latched?.file) return latched;
		}
		const recent = this.app.workspace.getMostRecentLeaf?.()?.view;
		if (recent instanceof MarkdownView && recent.file) return recent;
		return activeMarkdownView(this.app);
	}

	/** One button / hotkey that starts dictation from the selected input, stops it, or reopens review. */
	async toggleDictation(): Promise<void> {
		if (!this.engine || !this.controller) {
			new Notice("TinyASR: the speech engine is not ready. Open Settings → TinyASR and check Diagnostics.");
			return;
		}
		const state = this.controller.state;
		if (state === "idle") await this.startDictation();
		else if (state === "preparing" || state === "recording") await this.controller.stop();
		else if (state === "preview") this.openDictationWindow();
	}

	/** Starts microphone or system-audio capture using the selected input, with live note insertion when enabled. */
	async startDictation(source?: "microphone" | "system", opts: { live?: boolean } = {}): Promise<void> {
		if (!this.engine || !this.controller) {
			new Notice("TinyASR: the speech engine is not ready. Open Settings → TinyASR and check Diagnostics.");
			return;
		}
		if (this.controller.isBusy) {
			new Notice("TinyASR is already busy.");
			return;
		}
		const chosen = source ?? this.settings.inputSource;
		if (chosen === "system" && !this.settings.systemAudioDeviceId && !this.capabilities.displayMedia) {
			new Notice("TinyASR: system audio capture is not available here. Pick a loopback audio input in the TinyASR panel or use the microphone.");
			return;
		}
		const wantLive = opts.live ?? this.settings.liveInsert;
		const liveSupported = this.settings.insertMode === "cursor" || this.settings.insertMode === "end";
		this.liveFailedNoticeShown = false;
		this.handlingPreview = false;
		// startMicrophone captures the target note synchronously before its first await.
		const run = this.controller.startMicrophone(chosen);
		const target = this.controller.target;
		if (wantLive && liveSupported && target.path && target.cursor) {
			const inserter = new LiveInserter(this.app, target.path, target.cursor);
			this.liveInserter = inserter.alive ? inserter : null;
		} else {
			this.liveInserter = null;
		}
		await run;
		if (this.controller.state === "idle" && this.liveInserter) {
			this.liveInserter = null;
		}
	}

	/** Cancel the current recording/transcription; explicit cancel also removes text live-inserted in this session. */
	async cancelDictation(): Promise<void> {
		if (this.liveInserter) {
			this.liveInserter.remove();
			this.liveInserter = null;
		}
		this.handlingPreview = false;
		await this.controller.cancel();
		if (this.dictationModal) this.dictationModal.close();
	}

	private async onStatusBarClick(): Promise<void> {
		if (this.controller?.state === "transcribing" || this.controller?.state === "finalizing") {
			this.openDictationWindow();
			return;
		}
		await this.toggleDictation();
	}

	/** Show/hide the ribbon icon and status-bar control according to the "Dictation control" setting. */
	applyDictationControls(): void {
		const mode = this.settings.dictationControl;
		const showRibbon = mode === "ribbon" || mode === "both";
		const showStatus = mode === "statusBar" || mode === "both";
		if (this.ribbonEl) this.ribbonEl.style.display = showRibbon ? "" : "none";
		if (this.statusBarEl) this.statusBarEl.style.display = showStatus ? "" : "none";
		this.refreshStatusBar();
	}

	refreshStatusBar(): void {
		const el = this.statusBarEl;
		const label = this.statusLabelEl;
		const dot = this.statusDotEl;
		if (!el || !label || !dot) return;
		const s = this.controller?.snapshot();
		let text = "TinyASR: Ready";
		let stateClass = "is-idle";
		let action = "Start dictation";
		if (this.installProgressText) {
			text = `TinyASR: ${this.installProgressText}`;
			stateClass = "is-busy";
			action = "Downloading a speech model";
		} else if (s) {
			switch (s.state) {
				case "preparing":
					text = "TinyASR: Preparing…";
					stateClass = "is-busy";
					action = "Preparing dictation";
					break;
				case "recording":
					text = `TinyASR: ${s.source === "system" ? "Sys audio" : "Mic"} ${formatTime(s.elapsed)}`;
					stateClass = "is-recording";
					action = "Stop dictation";
					break;
				case "finalizing":
					text = "TinyASR: Finishing…";
					stateClass = "is-busy";
					action = "Finishing dictation";
					break;
				case "transcribing":
					text = `TinyASR: Transcribing ${s.progress === null ? "" : `${Math.round(s.progress * 100)}%`}`.trim();
					stateClass = "is-busy";
					action = "Show transcription progress";
					break;
				case "preview":
					text = "TinyASR: Review transcript";
					stateClass = "is-preview";
					action = "Open the transcript review window";
					break;
				default:
					break;
			}
		}
		label.setText(text);
		el.setAttribute("aria-label", `TinyASR — ${action}. Click to ${action.toLowerCase()}.`);
		el.setAttribute("title", `${text} — click to ${action.toLowerCase()}`);
		el.removeClass("is-idle", "is-busy", "is-recording", "is-preview");
		el.addClass(stateClass);
	}

	// ------------------------------------------------------------------ engine

	async startEngine(): Promise<void> {
		const previous = this.engine;
		this.engine = null;
		this.models?.markAllUnloaded();
		if (previous) {
			try {
				await previous.dispose();
			} catch (e) {
				console.warn("[TinyASR] previous engine dispose failed", e);
			}
		}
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
		try {
			await this.controller.cancel();
		} catch (e) {
			console.warn("[TinyASR] cancel before restart failed", e);
		}
		try {
			await this.startEngine();
			new Notice("TinyASR: engine restarted.");
		} catch (e) {
			const reason = e instanceof Error ? e.message : String(e);
			console.error("[TinyASR] engine restart failed", e);
			this.engine = null;
			this.models?.markAllUnloaded();
			new Notice(`TinyASR: the engine could not restart (${reason}). Check Diagnostics in Settings → TinyASR.`, 12000);
		}
	}

	// ------------------------------------------------------------------ commands

	private registerCommands(): void {
		const c = this.controller;
		this.addCommand({
			id: "toggle-dictation",
			name: "Start / stop dictation",
			icon: "mic",
			hotkeys: [{ modifiers: ["Mod", "Shift"], key: "D" }],
			callback: () => void this.toggleDictation(),
		});
		this.addCommand({ id: "open-panel", name: "Open TinyASR panel", icon: "audio-lines", callback: () => void this.activatePanel() });
		this.addCommand({ id: "start-dictation", name: "Start dictation", icon: "mic", checkCallback: (checking: boolean) => {
			if (c.isBusy) return false;
			if (!checking) void this.startDictation();
			return true;
		} });
		this.addCommand({ id: "stop-dictation", name: "Stop dictation", icon: "square", checkCallback: (checking: boolean) => {
			if (!c.isBusy || c.state === "preparing") return false;
			if (!checking) void c.stop();
			return true;
		} });
		this.addCommand({ id: "cancel-transcription", name: "Cancel transcription", icon: "x", checkCallback: (checking: boolean) => {
			if (!c.isBusy) return false;
			if (!checking) void this.cancelDictation();
			return true;
		} });
		this.addCommand({ id: "transcribe-audio-file", name: "Transcribe audio or video file", icon: "file-audio", callback: () => void this.transcribePickedFile() });
		this.addCommand({ id: "transcribe-system-audio", name: "Transcribe system audio", icon: "monitor", checkCallback: (checking: boolean) => {
			if (c.isBusy || (!this.capabilities.displayMedia && !this.settings.systemAudioDeviceId)) return false;
			if (!checking) void this.startDictation("system");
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
		try {
			const bytes = await this.app.vault.readBinary(file);
			await this.controller.transcribeBytes(bytes, file.name);
		} catch (e) {
			new Notice(`TinyASR: could not read ${file.name}: ${e instanceof Error ? e.message : String(e)}`, 8000);
		}
	}

	async transcribeBytes(bytes: ArrayBuffer, name: string): Promise<void> {
		await this.controller.transcribeBytes(bytes, name);
	}

	async transcribeDroppedFile(file: File): Promise<void> {
		if (this.controller.isBusy) {
			new Notice("TinyASR is already busy.");
			return;
		}
		try {
			const bytes = await file.arrayBuffer();
			if (bytes.byteLength === 0) throw new Error("the file is empty");
			await this.controller.transcribeBytes(bytes, file.name || "audio");
		} catch (e) {
			new Notice(`TinyASR: could not transcribe ${file.name}: ${e instanceof Error ? e.message : String(e)}`, 8000);
		}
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

	lastTranscript: string | null = null;

	private captureTarget(): DictationTarget {
		const view = this.activeMarkdownView();
		if (!view?.file) return { file: null, path: null, cursor: null };
		return { file: view.file, path: view.file.path, cursor: view.editor.getCursor("from") };
	}

	private showPreview(): void {
		this.lastTranscript = this.controller.transcriptWithTimestamps();
		if (!this.settings.showPreviewAfterStop && this.controller.source !== "file") {
			void this.insert(this.lastTranscript, this.settings.insertMode, false).then(r => {
				if (r) new Notice(r);
				if (this.controller.state === "preview") this.controller.dismissPreview();
			});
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

	/** Downloads the VAD and one language pack with the same progress/cancel UI used everywhere else. */
	async ensurePackInstalled(packId: string): Promise<void> {
		await this.models.ensureVad(p => this.showInstallProgress(p));
		await this.models.ensurePack(packId, p => this.showInstallProgress(p), this.installAbort?.signal);
		this.hideInstallProgress();
	}

	openModelManager(): void {
		new ModelManagerModal(this.app, {
			settings: () => this.settings,
			models: () => this.models,
			saveSettings: () => this.saveSettings(),
			installPack: async packId => {
				await this.ensurePackInstalled(packId);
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
		this.installProgressText = formatInstallProgress(p);
		this.installModal.update(p, "Downloading speech model");
		this.refreshStatusBar();
	}

	private hideInstallProgress(): void {
		this.installProgressText = null;
		this.refreshStatusBar();
		window.setTimeout(() => {
			this.installModal?.close();
			this.installModal = null;
			this.installAbort = null;
			this.refreshStatusBar();
		}, 400);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		this.applyDictationControls();
	}
}

export default TinyAsrPlugin;
export type { TinyAsrPlugin };

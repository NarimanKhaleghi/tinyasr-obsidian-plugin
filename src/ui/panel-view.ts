/**
 * The dedicated TinyASR tab: input selection (microphone vs system audio, with devices), output target and live
 * insertion, language, quick controls and a live transcript. Everything here drives the same DictationController
 * as the status bar, hotkey and modals, so there is one state machine and one place where audio comes from.
 */
import { ItemView, Notice, setIcon } from "obsidian";
import type { App, WorkspaceLeaf } from "obsidian";
import { listAudioInputs, type AudioInputDevice } from "@/capture/audio-devices";
import { systemAudioSupported } from "@/capture/system-audio-capture";
import { formatTime } from "@/application/controller";
import { languageDisplayName } from "@/models/catalog";
import { renderNoteName } from "@/markdown/inserter";
import { LanguageSuggestModal } from "@/ui/language-suggest-modal";
import type { InsertMode } from "@/settings/settings";
import type { TinyAsrPlugin } from "@/main";

export const VIEW_TYPE_TINYASR = "tinyasr-panel";

export class TinyAsrPanelView extends ItemView {
	private readonly plugin: TinyAsrPlugin;
	private unsubscribe: (() => void) | null = null;
	private devices: AudioInputDevice[] = [];
	private devicesLoaded = false;

	private pillEl!: HTMLElement;
	private statusEl!: HTMLElement;
	private sourceButtons: Record<"microphone" | "system", HTMLButtonElement> = {} as Record<"microphone" | "system", HTMLButtonElement>;
	private deviceSelect!: HTMLSelectElement;
	private inputHintEl!: HTMLElement;
	private micBtn!: HTMLButtonElement;
	private micIconEl!: HTMLElement;
	private micLabelEl!: HTMLElement;
	private micSubEl!: HTMLElement;
	private cancelBtn!: HTMLButtonElement;
	private liveTextEl!: HTMLElement;
	private langBtn!: HTMLButtonElement;
	private outputSelect!: HTMLSelectElement;
	private liveToggle!: HTMLInputElement;
	private liveToggleRow!: HTMLElement;
	private targetEl!: HTMLElement;
	private dropEl!: HTMLElement;

	constructor(leaf: WorkspaceLeaf, plugin: TinyAsrPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return VIEW_TYPE_TINYASR;
	}

	getDisplayText(): string {
		return "TinyASR";
	}

	override getIcon(): string {
		return "audio-lines";
	}

	override async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass("tinyasr-panel-host");
		this.build();
		this.unsubscribe = this.plugin.controller.subscribe(() => this.render());
		this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.renderTarget()));
		this.registerEvent(this.app.workspace.on("file-open", () => this.renderTarget()));
		await this.loadDevices();
		this.render();
	}

	override async onClose(): Promise<void> {
		this.unsubscribe?.();
		this.unsubscribe = null;
		this.contentEl.empty();
	}

	private get appRef(): App {
		return this.app;
	}

	private build(): void {
		const root = this.contentEl.createDiv({ cls: "tinyasr-panel" });

		// ---- header
		const header = root.createDiv({ cls: "tinyasr-panel-header" });
		const titleWrap = header.createDiv({ cls: "tinyasr-panel-title-wrap" });
		const logo = titleWrap.createSpan({ cls: "tinyasr-panel-logo" });
		setIcon(logo, "audio-lines");
		titleWrap.createSpan({ cls: "tinyasr-panel-title", text: "TinyASR" });
		this.pillEl = header.createSpan({ cls: "tinyasr-panel-pill" });

		// ---- language row
		const topRow = root.createDiv({ cls: "tinyasr-panel-toprow" });
		this.langBtn = topRow.createEl("button", { cls: "tinyasr-panel-lang", attr: { type: "button", "aria-label": "Change dictation language" } });
		const langIcon = this.langBtn.createSpan({ cls: "tinyasr-panel-btn-icon" });
		setIcon(langIcon, "languages");
		this.langBtn.createSpan({ cls: "tinyasr-panel-lang-label" });
		this.langBtn.addEventListener("click", () => this.pickLanguage());

		// ---- input source
		const inputSection = root.createDiv({ cls: "tinyasr-panel-section" });
		inputSection.createDiv({ cls: "tinyasr-panel-section-title", text: "Input" });
		const seg = inputSection.createDiv({ cls: "tinyasr-panel-seg", attr: { role: "group", "aria-label": "Audio input source" } });
		for (const [source, label, iconName] of [
			["microphone", "Microphone", "mic"],
			["system", "System audio", "monitor"],
		] as const) {
			const b = seg.createEl("button", { cls: "tinyasr-panel-seg-btn", attr: { type: "button", "data-source": source } });
			const ic = b.createSpan({ cls: "tinyasr-panel-btn-icon" });
			setIcon(ic, iconName);
			b.createSpan({ text: label });
			b.addEventListener("click", () => void this.selectSource(source));
			this.sourceButtons[source] = b;
		}
		const deviceRow = inputSection.createDiv({ cls: "tinyasr-panel-device-row" });
		this.deviceSelect = deviceRow.createEl("select", { cls: "dropdown tinyasr-panel-device", attr: { "aria-label": "Input device" } });
		this.deviceSelect.addEventListener("change", () => void this.onDeviceChange());
		const refreshBtn = deviceRow.createEl("button", { cls: "tinyasr-panel-icon-btn", attr: { type: "button", "aria-label": "Refresh audio devices", title: "Refresh audio devices" } });
		setIcon(refreshBtn, "refresh-cw");
		refreshBtn.addEventListener("click", () => void this.loadDevices().then(() => this.render()));
		this.inputHintEl = inputSection.createDiv({ cls: "tinyasr-panel-hint" });

		// ---- main record button
		const micWrap = root.createDiv({ cls: "tinyasr-panel-mic-wrap" });
		this.micBtn = micWrap.createEl("button", { cls: "tinyasr-panel-mic", attr: { type: "button" } });
		this.micIconEl = this.micBtn.createSpan({ cls: "tinyasr-panel-mic-icon" });
		setIcon(this.micIconEl, "mic");
		const micText = this.micBtn.createSpan({ cls: "tinyasr-panel-mic-text" });
		this.micLabelEl = micText.createSpan({ cls: "tinyasr-panel-mic-label" });
		this.micSubEl = micText.createSpan({ cls: "tinyasr-panel-mic-sub" });
		this.micBtn.addEventListener("click", () => void this.onMicClick());

		const subRow = micWrap.createDiv({ cls: "tinyasr-panel-subrow" });
		this.statusEl = subRow.createSpan({ cls: "tinyasr-panel-status" });
		this.cancelBtn = subRow.createEl("button", { cls: "tinyasr-panel-link", text: "Cancel", attr: { type: "button", "aria-label": "Cancel dictation or transcription" } });
		this.cancelBtn.addEventListener("click", () => void this.plugin.cancelDictation());

		// ---- live transcript
		const transcriptSection = root.createDiv({ cls: "tinyasr-panel-section" });
		transcriptSection.createDiv({ cls: "tinyasr-panel-section-title", text: "Transcript" });
		this.liveTextEl = transcriptSection.createDiv({ cls: "tinyasr-panel-live", attr: { dir: "auto", "aria-live": "polite" } });

		// ---- output / insertion
		const outputSection = root.createDiv({ cls: "tinyasr-panel-section" });
		outputSection.createDiv({ cls: "tinyasr-panel-section-title", text: "Output" });
		this.outputSelect = outputSection.createEl("select", { cls: "dropdown tinyasr-panel-output", attr: { "aria-label": "Where the transcript goes" } });
		for (const [value, label] of [
			["cursor", "At the cursor in the current note"],
			["end", "At the end of the current note"],
			["newNote", "Create a new note"],
			["clipboard", "Copy to the clipboard"],
		] as const) {
			this.outputSelect.createEl("option", { value, text: label });
		}
		this.outputSelect.addEventListener("change", () => void this.onOutputChange());
		this.liveToggleRow = outputSection.createEl("label", { cls: "tinyasr-panel-check" });
		this.liveToggle = this.liveToggleRow.createEl("input", { type: "checkbox" });
		this.liveToggle.addEventListener("change", () => void this.onLiveToggle());
		this.liveToggleRow.createSpan({ text: "Write directly into the note while speaking (live)" });
		this.targetEl = outputSection.createDiv({ cls: "tinyasr-panel-target" });

		// ---- actions
		const actions = root.createDiv({ cls: "tinyasr-panel-cards" });
		this.fileCard(actions, "file-audio", "Transcribe a file", "Audio or video · MP3, MP4, WAV, MKV…", () => void this.plugin.transcribePickedFile());
		this.fileCard(actions, "download", "Models & languages", "Download or remove language models", () => this.plugin.openModelManager());

		// ---- drop zone
		this.dropEl = root.createDiv({ cls: "tinyasr-panel-drop" });
		const dropIcon = this.dropEl.createSpan({ cls: "tinyasr-panel-drop-icon" });
		setIcon(dropIcon, "upload");
		this.dropEl.createSpan({ text: "Drop an audio or video file here" });
		root.createDiv({ cls: "tinyasr-panel-privacy", text: "On-device speech recognition. Audio and text never leave this computer." });

		// ---- drag & drop (system files, including video)
		root.addEventListener("dragover", e => {
			if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
				e.preventDefault();
				e.dataTransfer.dropEffect = "copy";
				this.dropEl.addClass("is-dragover");
			}
		});
		root.addEventListener("dragleave", e => {
			if (!root.contains(e.relatedTarget as Node | null)) this.dropEl.removeClass("is-dragover");
		});
		root.addEventListener("drop", e => {
			this.dropEl.removeClass("is-dragover");
			const files = e.dataTransfer?.files;
			if (files && files.length > 0) {
				e.preventDefault();
				const file = files[0]!;
				void this.plugin.transcribeDroppedFile(file);
			}
		});
	}

	private fileCard(parent: HTMLElement, iconName: string, title: string, sub: string, onClick: () => void): void {
		const b = parent.createEl("button", { cls: "tinyasr-panel-card", attr: { type: "button" } });
		const ic = b.createSpan({ cls: "tinyasr-panel-card-icon" });
		setIcon(ic, iconName);
		const text = b.createSpan({ cls: "tinyasr-panel-card-text" });
		text.createSpan({ cls: "tinyasr-panel-card-title", text: title });
		text.createSpan({ cls: "tinyasr-panel-card-sub", text: sub });
		b.addEventListener("click", onClick);
	}

	private async loadDevices(): Promise<void> {
		this.devices = await listAudioInputs();
		this.devicesLoaded = true;
	}

	private async selectSource(source: "microphone" | "system"): Promise<void> {
		if (this.plugin.controller.isBusy) {
			new Notice("TinyASR: stop the current recording before changing the input.");
			return;
		}
		this.plugin.settings.inputSource = source;
		await this.plugin.saveSettings();
		this.populateDeviceSelect();
		this.render();
	}

	private async onDeviceChange(): Promise<void> {
		if (this.plugin.controller.isBusy) {
			new Notice("TinyASR: stop the current recording before changing the input device.");
			this.populateDeviceSelect();
			return;
		}
		const value = this.deviceSelect.value;
		if (this.plugin.settings.inputSource === "system") this.plugin.settings.systemAudioDeviceId = value;
		else this.plugin.settings.microphoneDeviceId = value;
		await this.plugin.saveSettings();
		this.render();
	}

	private async onOutputChange(): Promise<void> {
		this.plugin.settings.insertMode = this.outputSelect.value as InsertMode;
		await this.plugin.saveSettings();
		this.render();
	}

	private async onLiveToggle(): Promise<void> {
		this.plugin.settings.liveInsert = this.liveToggle.checked;
		await this.plugin.saveSettings();
		this.render();
	}

	private async pickLanguage(): Promise<void> {
		new LanguageSuggestModal(this.appRef, async code => {
			const s = this.plugin.settings;
			const previous = s.languageCode;
			s.languageCode = code;
			if (s.fallbackLanguageCode === previous) s.fallbackLanguageCode = code;
			await this.plugin.saveSettings();
			this.render();
		}).open();
	}

	private async onMicClick(): Promise<void> {
		const state = this.plugin.controller.state;
		if (state === "preview") {
			this.plugin.openDictationWindow();
			return;
		}
		await this.plugin.toggleDictation();
	}

	private populateDeviceSelect(): void {
		const s = this.plugin.settings;
		const source = s.inputSource;
		const select = this.deviceSelect;
		select.empty();
		if (source === "microphone") {
			select.createEl("option", { value: "", text: "System default microphone" });
			for (const d of this.devices) select.createEl("option", { value: d.deviceId, text: d.label });
			const saved = s.microphoneDeviceId;
			if (saved && !this.devices.some(d => d.deviceId === saved)) select.createEl("option", { value: saved, text: "Saved microphone (not currently connected)" });
			select.value = s.microphoneDeviceId;
		} else {
			const shareLabel = systemAudioSupported() ? "Screen / tab share dialog (where supported)" : "Screen / tab share dialog (not supported on this device)";
			select.createEl("option", { value: "", text: shareLabel });
			const monitors = this.devices.filter(d => d.isMonitor);
			const others = this.devices.filter(d => !d.isMonitor);
			for (const d of monitors) select.createEl("option", { value: d.deviceId, text: `${d.label} (loopback)` });
			for (const d of others) select.createEl("option", { value: d.deviceId, text: d.label });
			const saved = s.systemAudioDeviceId;
			if (saved && !this.devices.some(d => d.deviceId === saved)) select.createEl("option", { value: saved, text: "Saved audio input (not currently connected)" });
			select.value = s.systemAudioDeviceId;
		}
	}

	private inputDescription(): string {
		const s = this.plugin.settings;
		if (s.inputSource === "microphone") {
			const d = this.devices.find(x => x.deviceId === s.microphoneDeviceId);
			return d ? `Microphone — ${d.label}` : s.microphoneDeviceId ? "Microphone — saved device" : "Microphone — system default";
		}
		if (!s.systemAudioDeviceId) return systemAudioSupported() ? "System audio — screen/tab share dialog" : "System audio — share dialog not supported on this device";
		const d = this.devices.find(x => x.deviceId === s.systemAudioDeviceId);
		return d ? `System audio — ${d.label}${d.isMonitor ? " (loopback)" : ""}` : "System audio — saved input";
	}

	private render(): void {
		const s = this.plugin.settings;
		const snap = this.plugin.controller.snapshot();
		const busy = this.plugin.controller.isBusy;
		const source = s.inputSource;

		// pill + status
		let pill = "Ready";
		let pillClass = "is-idle";
		if (snap.state === "preparing") { pill = "Preparing"; pillClass = "is-busy"; }
		else if (snap.state === "recording") { pill = "Recording"; pillClass = "is-recording"; }
		else if (snap.state === "finalizing") { pill = "Finishing"; pillClass = "is-busy"; }
		else if (snap.state === "transcribing") { pill = snap.progress === null ? "Transcribing" : `Transcribing ${Math.round(snap.progress * 100)}%`; pillClass = "is-busy"; }
		else if (snap.state === "preview") { pill = "Review"; pillClass = "is-preview"; }
		this.pillEl.setText(pill);
		this.pillEl.removeClass("is-idle", "is-busy", "is-recording", "is-preview");
		this.pillEl.addClass(pillClass);

		// language
		const lang = languageDisplayName(s.languageCode);
		const langLabel = this.langBtn.querySelector(".tinyasr-panel-lang-label");
		if (langLabel) langLabel.setText(s.languageMode === "auto" ? "Automatic language" : `${lang.nativeName} · ${lang.name}`);
		this.langBtn.disabled = busy;

		// input controls
		for (const key of ["microphone", "system"] as const) {
			const b = this.sourceButtons[key];
			b.toggleClass("is-active", source === key);
			b.disabled = busy;
			b.setAttribute("aria-pressed", source === key ? "true" : "false");
		}
		this.populateDeviceSelect();
		this.deviceSelect.disabled = busy;
		const using = snap.source ?? source;
		const inputText = snap.state === "recording" || snap.state === "preparing" ? this.describeSource(using) : this.inputDescription();
		this.inputHintEl.setText(`Active input: ${inputText}`);
		if (source === "system" && !s.systemAudioDeviceId && !systemAudioSupported()) {
			const monitors = this.devices.filter(d => d.isMonitor);
			this.inputHintEl.setText(`${inputText}${monitors.length ? " · loopback input available below" : " · tip: pick a loopback/monitor device if your share dialog has no audio"}`);
		}

		// main button
		const liveMode = s.liveInsert && (s.insertMode === "cursor" || s.insertMode === "end");
		this.micBtn.removeClass("is-recording", "is-busy", "is-preview");
		this.micIconEl.empty();
		this.cancelBtn.style.display = busy ? "" : "none";
		if (snap.state === "recording") {
			this.micIconEl.createSpan({ cls: "tinyasr-rec-dot" });
			this.micLabelEl.setText("Stop dictating");
			this.micSubEl.setText(`${this.describeSource(using)} · ${formatTime(snap.elapsed)}`);
			this.micBtn.addClass("is-recording");
			this.statusEl.setText(`Recording from ${this.describeSource(using)}`);
		} else if (snap.state === "preparing") {
			setIcon(this.micIconEl, "loader");
			this.micLabelEl.setText("Preparing…");
			this.micSubEl.setText(this.describeSource(using));
			this.micBtn.addClass("is-busy");
			this.statusEl.setText("Preparing the model and input…");
		} else if (snap.state === "finalizing") {
			setIcon(this.micIconEl, "loader");
			this.micLabelEl.setText("Finishing…");
			this.micSubEl.setText(this.describeSource(using));
			this.micBtn.addClass("is-busy");
			this.statusEl.setText("Finishing the transcript…");
		} else if (snap.state === "transcribing") {
			setIcon(this.micIconEl, "loader");
			this.micLabelEl.setText("Transcribing…");
			const pct = snap.progress === null ? "" : ` ${Math.round(snap.progress * 100)}%`;
			this.micSubEl.setText(`${snap.source === "file" ? "File" : "Audio"}${pct}`);
			this.micBtn.addClass("is-busy");
			this.statusEl.setText(snap.progress === null ? "Transcribing…" : `Transcribing… ${Math.round(snap.progress * 100)}%`);
		} else if (snap.state === "preview") {
			setIcon(this.micIconEl, "file-text");
			this.micLabelEl.setText("Review transcript");
			this.micSubEl.setText("Insert, copy or discard");
			this.micBtn.addClass("is-preview");
			this.statusEl.setText("Ready for review");
		} else {
			setIcon(this.micIconEl, "mic");
			this.micLabelEl.setText(liveMode ? "Dictate into note" : "Start dictation");
			this.micSubEl.setText(this.inputDescription());
			this.statusEl.setText(s.liveInsert && liveMode ? "Text is written into the note as you speak" : "Stops for review before inserting");
		}

		// live transcript
		const partial = snap.partial ? (snap.text ? `\n\n${snap.partial}` : snap.partial) : "";
		const current = snap.text + partial;
		const fallback = !current && snap.state === "idle" ? this.plugin.lastTranscript ?? "" : "";
		const shown = current || fallback;
		this.liveTextEl.setText(shown || (busy ? "…" : "Your transcript will appear here."));
		this.liveTextEl.toggleClass("is-empty", !shown);

		// output controls
		this.outputSelect.value = s.insertMode;
		this.outputSelect.disabled = busy;
		this.liveToggle.checked = s.liveInsert;
		this.liveToggle.disabled = busy;
		const supportsLive = s.insertMode === "cursor" || s.insertMode === "end";
		this.liveToggleRow.toggleClass("is-disabled", !supportsLive);
		this.liveToggleRow.setAttribute("title", supportsLive ? "" : "Live typing works with “At the cursor” or “At the end of the current note”.");
		this.renderTarget();
	}

	private describeSource(source: "microphone" | "system" | "file"): string {
		if (source === "file") return "File";
		const s = this.plugin.settings;
		if (source === "microphone") {
			const d = this.devices.find(x => x.deviceId === s.microphoneDeviceId);
			return d ? `Mic · ${d.label}` : "Mic · system default";
		}
		if (!s.systemAudioDeviceId) return systemAudioSupported() ? "System audio — screen/tab share dialog" : "System audio — share dialog not supported on this device";
		const d = this.devices.find(x => x.deviceId === s.systemAudioDeviceId);
		return d ? `System audio · ${d.label}` : "System audio · selected input";
	}

	private renderTarget(): void {
		const s = this.plugin.settings;
		const snap = this.plugin.controller.snapshot();
		if (snap.state === "recording" || snap.state === "preparing" || snap.state === "finalizing") {
			const target = this.plugin.controller.target;
			if (target.path) {
				this.targetEl.setText(`Writing into: ${target.path}`);
				this.targetEl.removeClass("is-missing");
				return;
			}
		}
		if (s.insertMode === "clipboard") {
			this.targetEl.setText("Destination: clipboard (nothing is typed into a note)");
			this.targetEl.removeClass("is-missing");
			return;
		}
		if (s.insertMode === "newNote") {
			const folder = s.newNoteFolder.trim();
			this.targetEl.setText(`Destination: new note “${renderNoteName(s.newNoteNameTemplate)}”${folder ? ` in ${folder}` : " in the vault root"}`);
			this.targetEl.removeClass("is-missing");
			return;
		}
		const view = this.plugin.activeMarkdownView();
		if (view?.file) {
			const cursor = view.editor.getCursor("from");
			const where = s.insertMode === "end" ? "at the end" : `at line ${cursor.line + 1}, column ${cursor.ch + 1}`;
			this.targetEl.setText(`Writing into: ${view.file.path} · ${where}`);
			this.targetEl.removeClass("is-missing");
		} else {
			this.targetEl.setText("No note is open — open a note to write into, or choose New note / Clipboard.");
			this.targetEl.addClass("is-missing");
		}
	}
}

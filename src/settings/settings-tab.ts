/**
 * Settings (spec §7): Basic first; Advanced is collapsed. The user never needs to know what a beam, VAD or
 * WebAssembly is to dictate a note.
 */
import { Notice, PluginSettingTab, Setting, TFolder } from "obsidian";
import type { App, DropdownComponent } from "obsidian";
import { listAudioInputs } from "@/capture/audio-devices";
import { electronLoopbackAvailable } from "@/capture/system-audio-capture";
import { allAsrCodes, CATALOG, languageDisplayName, lidUntranscribableCodes, normalizeAsrCode, packById } from "@/models/catalog";
import { describePlatform } from "@/platform/platform";
import { choosePack, type TinyAsrSettings } from "@/settings/settings";
import { LanguageSuggestModal } from "@/ui/language-suggest-modal";
import type { TinyAsrPlugin } from "@/main";

const CATALOG_DEFAULT_BASE = CATALOG.upstreamBaseUrl;

export class TinyAsrSettingTab extends PluginSettingTab {
	private readonly plugin: TinyAsrPlugin;

	constructor(app: App, plugin: TinyAsrPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	override display(): void {
		const { containerEl } = this;
		containerEl.empty();
		const s = () => this.plugin.settings;

		// ------------------------------------------------------------------ Quick setup
		containerEl.createEl("h3", { text: "Quick setup" });
		new Setting(containerEl)
			.setName("Dictation language")
			.setDesc(`Current: ${languageLabel(s().languageCode)}. ${s().languageMode === "auto" ? "Automatic detection is on." : "Persian, English and 90+ other languages are available."}`)
			.addButton(b =>
				b.setButtonText("Change").onClick(() => {
					new LanguageSuggestModal(this.app, async code => {
						const previous = s().languageCode;
						s().languageCode = code;
						if (s().fallbackLanguageCode === previous) s().fallbackLanguageCode = code;
						await this.plugin.saveSettings();
						this.display();
					}).open();
				}),
			);
		const packId = choosePack(s(), s().languageMode === "auto" ? s().fallbackLanguageCode : s().languageCode);
		const pack = packId ? packById(packId) : undefined;
		if (pack) {
			new Setting(containerEl)
				.setName(`Speech model (${pack.modelId})`)
				.setDesc(`${(pack.compressedBytes / 1048576).toFixed(1)} MB · ${pack.languages.map(l => l.code).join(", ")} · downloaded once, then works offline.`)
				.addButton(b =>
					b.setButtonText("Download / prepare").onClick(async () => {
						try {
							await this.plugin.ensurePackInstalled(pack.modelId);
							new Notice(`TinyASR: model ${pack.modelId} is ready`);
						} catch (e) {
							new Notice(`TinyASR: ${e instanceof Error ? e.message : String(e)}`, 8000);
						}
					}),
				)
				.addButton(b => b.setButtonText("All models").onClick(() => this.plugin.openModelManager()));
		}
		new Setting(containerEl)
			.setName("Start dictating")
			.setDesc("Open a note, put the cursor where text should go, then start. Default shortcut: Ctrl/Cmd + Shift + D (change it under Settings → Hotkeys). Choose the input, device and output in the TinyASR panel.")
			.addButton(b => b.setButtonText("Start dictation").setCta().onClick(() => void this.plugin.startDictation()))
			.addButton(b => b.setButtonText("Open TinyASR panel").onClick(() => void this.plugin.activatePanel()));

		// ------------------------------------------------------------------ Basic
		containerEl.createEl("h3", { text: "Language" });
		new Setting(containerEl)
			.setName("Language mode")
			.setDesc("Manual: you choose the language. Automatic: the first seconds of speech identify it (downloads a small extra model).")
			.addDropdown(dd =>
				dd.addOption("manual", "Manual").addOption("auto", "Automatic").setValue(s().languageMode).onChange(async v => {
					s().languageMode = v === "auto" ? "auto" : "manual";
					await this.plugin.saveSettings();
					this.display();
				}),
			);
		if (s().languageMode === "manual") {
			new Setting(containerEl)
				.setName("Language")
				.setDesc("The language you dictate in. Other languages can be added under “Models”.")
				.addButton(b =>
					b.setButtonText(languageLabel(s().languageCode)).onClick(() => {
						new LanguageSuggestModal(this.app, async code => {
							const previous = s().languageCode;
							s().languageCode = code;
							// keep the fallback in sync until the user sets it deliberately
							if (s().fallbackLanguageCode === previous) s().fallbackLanguageCode = code;
							await this.plugin.saveSettings();
							this.display();
						}).open();
					}),
				);
		} else {
			new Setting(containerEl)
				.setName("Fallback language")
				.setDesc("Used when the detected language is uncertain or has no installed model.")
				.addButton(b =>
					b.setButtonText(languageLabel(s().fallbackLanguageCode)).onClick(() => {
						new LanguageSuggestModal(this.app, async code => {
							s().fallbackLanguageCode = code;
							await this.plugin.saveSettings();
							this.display();
						}, "Choose the fallback language").open();
					}),
				);
			new Setting(containerEl)
				.setName("Detection confidence")
				.setDesc(`Below this probability the fallback language is used and a notice tells you. Current: ${Math.round(s().lidConfidenceThreshold * 100)}%.`)
				.addSlider(sl => sl.setLimits(0.3, 0.95, 0.05).setValue(s().lidConfidenceThreshold).setDynamicTooltip().onChange(async v => {
					s().lidConfidenceThreshold = v;
					await this.plugin.saveSettings();
				}));
		}

		containerEl.createEl("h3", { text: "Controls" });
		new Setting(containerEl)
			.setName("Dictation control")
			.setDesc("Which one-click start/stop control is shown. Commands and hotkeys always work, including Ctrl/Cmd + Shift + D.")
			.addDropdown(dd =>
				dd
					.addOption("both", "Ribbon and status bar")
					.addOption("ribbon", "Ribbon only")
					.addOption("statusBar", "Status bar only")
					.addOption("commandsOnly", "Commands only")
					.setValue(s().dictationControl)
					.onChange(async v => {
						s().dictationControl = v as TinyAsrSettings["dictationControl"];
						await this.plugin.saveSettings();
					}),
			);

		containerEl.createEl("h3", { text: "Inserting text" });
		new Setting(containerEl)
			.setName("Write directly into the note while speaking (live)")
			.setDesc("On: committed phrases appear in the current note as you dictate (\"At the cursor\" or \"At the end\"; no review window on stop). Off: the full transcript opens for review first. Explicit Cancel removes live-inserted text.")
			.addToggle(t => t.setValue(s().liveInsert).onChange(async v => { s().liveInsert = v; await this.plugin.saveSettings(); }));
		new Setting(containerEl).setName("Show the review window before inserting").setDesc("Used when live insertion is off (or for New note / Clipboard): the transcript opens in the review window before anything is inserted.").addToggle(t => t.setValue(s().showPreviewAfterStop).onChange(async v => { s().showPreviewAfterStop = v; await this.plugin.saveSettings(); }));
		new Setting(containerEl)
			.setName("Where to insert")
			.setDesc("The review window always lets you choose; this is the default action.")
			.addDropdown(dd =>
				dd
					.addOption("cursor", "At the cursor")
					.addOption("end", "At the end of the note")
					.addOption("clipboard", "Copy to clipboard")
					.addOption("newNote", "Create a new note")
					.setValue(s().insertMode)
					.onChange(async v => { s().insertMode = v as TinyAsrSettings["insertMode"]; await this.plugin.saveSettings(); }),
			);
		new Setting(containerEl).setName("New note name").setDesc("{{date}} and {{time}} are replaced.").addText(t => t.setValue(s().newNoteNameTemplate).onChange(async v => { s().newNoteNameTemplate = v; await this.plugin.saveSettings(); }));
		new Setting(containerEl).setName("New note folder").setDesc("Empty: the vault root.").addText(t => { t.setValue(s().newNoteFolder); t.inputEl.setAttribute("list", "tinyasr-folders"); t.onChange(async v => { s().newNoteFolder = v; await this.plugin.saveSettings(); }); });
		const dl = containerEl.createEl("datalist", { attr: { id: "tinyasr-folders" } });
		for (const f of listFolders(this.app)) dl.createEl("option", { attr: { value: f } });

		// ------------------------------------------------------------------ Models
		containerEl.createEl("h3", { text: "Models" });
		new Setting(containerEl).setName("Manage languages and models").setDesc("Download or delete language models; see what is on this device.").addButton(b => b.setButtonText("Open").onClick(() => this.plugin.openModelManager()));
		new Setting(containerEl).setName("Paragraphs and line breaks").setDesc("Adds punctuation-aware paragraph breaks for longer text (downloads a small extra model).").addToggle(t => t.setValue(s().paragraphs).onChange(async v => { s().paragraphs = v; await this.plugin.saveSettings(); }));
		new Setting(containerEl)
			.setName("Speed or accuracy")
			.setDesc("Fast is recommended for live dictation. Balanced runs a wider search on files and is slower.")
			.addDropdown(dd => dd.addOption("1", "Fast (greedy)").addOption("4", "Balanced (beam 4)").setValue(String(s().beam)).onChange(async v => { s().beam = v === "4" ? 4 : 1; await this.plugin.saveSettings(); }));
		this.renderScriptVariants(containerEl);

		// ------------------------------------------------------------------ Input
		containerEl.createEl("h3", { text: "Input" });
		new Setting(containerEl)
			.setName("Main dictation input")
			.setDesc("What the ribbon, status bar, hotkey and the TinyASR panel's main button record from. Echo-cancelled microphones are not used for system audio.")
			.addDropdown(dd =>
				dd.addOption("microphone", "Microphone").addOption("system", "System audio").setValue(s().inputSource).onChange(async v => {
					s().inputSource = v === "system" ? "system" : "microphone";
					await this.plugin.saveSettings();
					this.display();
				}),
			);
		new Setting(containerEl)
			.setName("Microphone device")
			.setDesc("Which physical or virtual microphone to record from. The list is filled from this device's audio inputs.")
			.addDropdown(dd => {
				dd.addOption("", "System default microphone");
				dd.setValue(s().microphoneDeviceId || "");
				dd.onChange(async v => { s().microphoneDeviceId = v; await this.plugin.saveSettings(); });
				void this.fillAudioInputs(dd, "microphone");
			});
		new Setting(containerEl)
			.setName("System audio input")
			.setDesc(electronLoopbackAvailable()
				? "On Obsidian desktop the default “Automatic” option captures the whole system playback directly (no share dialog, no screen video). You can also pick a specific loopback/monitor input here."
				: "How system playback is captured. On Linux/PipeWire, PulseAudio or Windows with a loopback device (Monitor of…, Stereo Mix, virtual cable) pick it here for direct capture without a share dialog; otherwise use the screen/tab share dialog and tick “Share audio”.")
			.addDropdown(dd => {
				dd.addOption("", electronLoopbackAvailable() ? "Whole system audio (automatic)" : "Screen / tab share dialog");
				dd.setValue(s().systemAudioDeviceId || "");
				dd.onChange(async v => { s().systemAudioDeviceId = v; await this.plugin.saveSettings(); this.display(); });
				void this.fillAudioInputs(dd, "system");
			});
		new Setting(containerEl)
			.setName("Microphone processing")
			.setDesc("Raw (recommended): the model was trained on unprocessed audio. Browser processing turns on echo cancellation, noise suppression and gain control.")
			.addDropdown(dd => dd.addOption("raw", "Raw").addOption("browser", "Browser processing").setValue(s().micProcessing).onChange(async v => { s().micProcessing = v === "browser" ? "browser" : "raw"; await this.plugin.saveSettings(); }));
		new Setting(containerEl).setName("System audio (capture test)").setDesc(this.systemAudioDescription()).addButton(b => b.setButtonText("Start system audio").setDisabled(!this.plugin.capabilities.displayMedia && !s().systemAudioDeviceId).onClick(() => void this.plugin.startDictation("system")));
		new Setting(containerEl).setName("Keep recordings in the vault").setDesc("Off by default. When on, each dictation is saved as a WAV file in the folder below. Audio never leaves your device either way.").addToggle(t => t.setValue(s().keepRecordingsInVault).onChange(async v => { s().keepRecordingsInVault = v; await this.plugin.saveSettings(); this.display(); }));
		if (s().keepRecordingsInVault) {
			new Setting(containerEl).setName("Recordings folder").addText(t => t.setValue(s().recordingsFolder).onChange(async v => { s().recordingsFolder = v; await this.plugin.saveSettings(); }));
		}

		// ------------------------------------------------------------------ Vocabulary
		containerEl.createEl("h3", { text: "Vocabulary" });
		new Setting(containerEl).setName("Favour custom words and names").setDesc("Gives the recognizer a list of names and terms to prefer. The list stays on your device.").addToggle(t => t.setValue(s().contextBias.enabled).onChange(async v => { s().contextBias.enabled = v; await this.plugin.saveSettings(); this.display(); }));
		if (s().contextBias.enabled) {
			new Setting(containerEl).setName("Names and terms").setDesc("One per line, or separated by commas.").addTextArea(t => {
				t.setValue(s().contextBias.phrases).setPlaceholder("Nariman\nTinyASR\nObsidian");
				t.inputEl.rows = 4;
				t.onChange(async v => { s().contextBias.phrases = v; await this.plugin.saveSettings(); });
			});
			new Setting(containerEl).setName("Also use the note title").setDesc("Only the title of the note you dictate into — never its content, tags or properties.").addToggle(t => t.setValue(s().contextBias.useNoteTitle).onChange(async v => { s().contextBias.useNoteTitle = v; await this.plugin.saveSettings(); }));
		}

		// ------------------------------------------------------------------ Privacy & storage
		containerEl.createEl("h3", { text: "Privacy and storage" });
		containerEl.createDiv({ cls: "tinyasr-privacy" }, el => {
			el.createEl("p", { text: "Audio is recognised on this device by TinyASR (WebAssembly). No audio, transcript, note title or vault content is sent anywhere. The only network use is downloading the model files you choose, from the pinned TinyASR release; each file is checked against its SHA-256 before it is used." });
		});
		new Setting(containerEl).setName("Storage used by models").addButton(b => b.setButtonText("Compute").onClick(async () => { new Notice(`Models use ${formatMiB(await this.plugin.models.storedBytes())}`); }));
		new Setting(containerEl).setName("Delete all downloaded models").setDesc("Removes every model from this device. They download again when needed.").addButton(b => b.setButtonText("Delete").setWarning().onClick(async () => { await this.plugin.models.clearCache(); this.plugin.models.markAllUnloaded(); new Notice("All models deleted"); }));

		// ------------------------------------------------------------------ Advanced (collapsed)
		const adv = containerEl.createEl("details", { cls: "tinyasr-advanced" });
		adv.createEl("summary", { text: "Advanced" });
		const advBody = adv.createDiv();
		new Setting(advBody).setName("Model download base URL").setDesc("Empty: the pinned upstream files on GitHub. A mirror must serve the same files; every download is still checked against the pinned SHA-256.").addText(t => { t.setValue(s().downloadBaseUrl); t.setPlaceholder(CATALOG_DEFAULT_BASE); t.onChange(async v => { s().downloadBaseUrl = v.trim(); await this.plugin.saveSettings(); }); });
		new Setting(advBody).setName("Maximum audio file length (minutes)").setDesc("Longer files are decoded in one step and can exhaust memory on phones.").addText(t => t.setValue(String(s().maxFileMinutes)).onChange(async v => { s().maxFileMinutes = Math.max(1, Number(v) || 120); await this.plugin.saveSettings(); }));
		new Setting(advBody).setName("Run the engine on the main thread").setDesc("Skips the background worker. Only useful if the worker fails on this device; the interface may stutter.").addToggle(t => t.setValue(s().disableWorker).onChange(async v => { s().disableWorker = v; await this.plugin.saveSettings(); this.plugin.restartEngine(); }));
		new Setting(advBody).setName("Show timestamps").setDesc("File transcription only: one [mm:ss] marker every few seconds.").addToggle(t => t.setValue(s().timestamps).onChange(async v => { s().timestamps = v; await this.plugin.saveSettings(); }));
		this.renderDiagnostics(advBody);
	}

	private renderScriptVariants(containerEl: HTMLElement): void {
		const s = () => this.plugin.settings;
		const groups: Array<{ base: string; title: string; options: string[] }> = [];
		const seen = new Set<string>();
		for (const code of allCodes()) {
			const base = code.split("-")[0]!;
			if (seen.has(base)) continue;
			seen.add(base);
			const variants = allCodes().filter(c => c === base || c.startsWith(base + "-"));
			if (variants.length > 1) groups.push({ base, title: languageDisplayName(base).name, options: variants });
		}
		for (const g of groups) {
			new Setting(containerEl)
				.setName(`Preferred spelling of ${g.title}`)
				.setDesc(g.options.map(o => languageDisplayName(o).name).join(" · "))
				.addDropdown(dd => {
					for (const o of g.options) dd.addOption(o, languageDisplayName(o).name);
					dd.setValue(s().preferredVariants[g.base] ?? g.options[0]!).onChange(async v => { s().preferredVariants[g.base] = v; await this.plugin.saveSettings(); });
				});
		}
	}

	private async fillAudioInputs(dd: DropdownComponent, kind: "microphone" | "system"): Promise<void> {
		const devices = await listAudioInputs();
		for (const d of devices) {
			const label = kind === "system" && d.isMonitor ? `${d.label} (loopback)` : d.label;
			dd.addOption(d.deviceId, label);
		}
		const saved = kind === "microphone" ? this.plugin.settings.microphoneDeviceId : this.plugin.settings.systemAudioDeviceId;
		if (saved && !devices.some(d => d.deviceId === saved)) dd.addOption(saved, "Saved input (not currently connected)");
		dd.setValue(saved || "");
	}

	private systemAudioDescription(): string {
		const c = this.plugin.capabilities;
		const s = this.plugin.settings;
		const route = s.systemAudioDeviceId ? "the selected loopback audio input" : electronLoopbackAvailable() ? "automatic whole-system loopback audio" : "the screen/tab share dialog";
		if (c.isMobile) return "Phones and tablets have no system-audio API. Use the microphone or an audio/video file.";
		if (!c.displayMedia && !s.systemAudioDeviceId) return "This window cannot share screen audio (getDisplayMedia is missing) and no loopback input is selected. Pick an audio input above or use the microphone.";
		return `Uses ${route}. For the share dialog, enable “Share audio” (tab or screen) — if the dialog offers no audio, select a loopback/monitor input above instead. If no audio track arrives, nothing is recorded and you are told.`;
	}

	private renderDiagnostics(containerEl: HTMLElement): void {
		containerEl.createEl("h4", { text: "Diagnostics" });
		const caps = this.plugin.capabilities;
		const host = this.plugin.engine;
		const lines = [
			`Platform: ${describePlatform(caps)}`,
			`Engine: ${host ? `${host.mode} · SIMD ${host.simd} · ABI ${host.abiVersion}` : "not started"}`,
			`Pinned TinyASR: ${this.plugin.pinnedCommit}`,
			`Worker fallback used: ${this.plugin.lastWorkerFallback ?? "no"}`,
			`Languages tinylid knows but no model transcribes: ${lidUntranscribableCodes().join(", ") || "none"}`,
		];
		const pre = containerEl.createEl("pre", { cls: "tinyasr-diag" });
		pre.setText(lines.join("\n"));
		new Setting(containerEl).setName("Copy diagnostics").addButton(b => b.setButtonText("Copy").onClick(() => void navigator.clipboard.writeText(lines.join("\n")).then(() => new Notice("Copied"))));
	}
}

function allCodes(): string[] {
	return allAsrCodes();
}

function languageLabel(code: string): string {
	const n = normalizeAsrCode(code) ?? code;
	const d = languageDisplayName(n);
	return d.name === d.nativeName ? `${d.name} (${n})` : `${d.name} · ${d.nativeName} (${n})`;
}

function listFolders(app: App): string[] {
	const out: string[] = [];
	const walk = (f: TFolder, prefix: string) => {
		for (const c of f.children) if (c instanceof TFolder) { const p = prefix ? `${prefix}/${c.name}` : c.name; out.push(p); walk(c, p); }
	};
	walk(app.vault.getRoot(), "");
	return out.sort();
}

function formatMiB(n: number): string {
	return `${(n / 1048576).toFixed(1)} MB`;
}

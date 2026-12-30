/**
 * The dictation window: live transcript while recording, progress while transcribing a file, then an editable
 * preview with the insertion choices (spec §5.2, §5.3, §5.5). Transcript text is only ever set with setText /
 * textarea.value — never innerHTML (spec §11.3).
 */
import { ButtonComponent, Modal, Notice } from "obsidian";
import type { App } from "obsidian";
import type { ControllerSnapshot, DictationController } from "@/application/controller";
import { formatTime } from "@/application/controller";
import { languageDisplayName } from "@/models/catalog";
import type { InsertMode, TinyAsrSettings } from "@/settings/settings";

export interface DictationModalHooks {
	settings(): TinyAsrSettings;
	/** Performs the insertion; returns a human-readable result. */
	insert(text: string, mode: InsertMode, useCurrentNote: boolean): Promise<string>;
	/** "Notes/Ideas.md" — the note the dictation started in. */
	targetDescription(): string;
	targetIsOpen(): boolean;
}

export class DictationModal extends Modal {
	/** Called after the window has closed (the plugin drops its reference here). */
	onClosed: (() => void) | null = null;
	private readonly controller: DictationController;
	private readonly hooks: DictationModalHooks;
	private unsubscribe: (() => void) | null = null;
	private body!: HTMLElement;
	private liveText: HTMLElement | null = null;
	private timeEl: HTMLElement | null = null;
	private langEl: HTMLElement | null = null;
	private statusEl: HTMLElement | null = null;
	private progressBar: HTMLElement | null = null;
	private progressRow: HTMLElement | null = null;
	private textarea: HTMLTextAreaElement | null = null;
	private lastRendered = "";

	constructor(app: App, controller: DictationController, hooks: DictationModalHooks) {
		super(app);
		this.controller = controller;
		this.hooks = hooks;
		this.modalEl.addClass("tinyasr-modal");
	}

	override onOpen(): void {
		this.titleEl.setText("TinyASR dictation");
		this.body = this.contentEl.createDiv({ cls: "tinyasr-body" });
		this.unsubscribe = this.controller.subscribe(s => this.render(s));
	}

	override onClose(): void {
		this.unsubscribe?.();
		this.unsubscribe = null;
		this.contentEl.empty();
		this.onClosed?.();
	}

	/** Closing the window while recording finishes the dictation (keeps the text) instead of dropping it. */
	override close(): void {
		const s = this.controller.state;
		if (s === "recording" || s === "preparing") {
			void this.controller.stop();
			return;
		}
		if (s === "preview") this.controller.dismissPreview();
		super.close();
	}

	private render(s: ControllerSnapshot): void {
		switch (s.state) {
			case "preparing":
				this.renderPreparing(s);
				break;
			case "recording":
				this.renderRecording(s);
				break;
			case "finalizing":
			case "transcribing":
				this.renderWorking(s);
				break;
			case "preview":
				this.renderPreview(s);
				break;
			default:
				break;
		}
	}

	private renderPreparing(_s: ControllerSnapshot): void {
		if (this.statusEl) return;
		this.body.empty();
		this.statusEl = this.body.createDiv({ cls: "tinyasr-status" });
		this.statusEl.setText("Preparing…");
		this.body.createDiv({ cls: "tinyasr-hint" }).setText("Preparing the speech model. The first time, it downloads once and is kept on this device.");
	}

	private renderRecording(s: ControllerSnapshot): void {
		if (!this.liveText) {
			this.body.empty();
			this.statusEl = null;
			const head = this.body.createDiv({ cls: "tinyasr-live-head" });
			head.createSpan({ cls: "tinyasr-rec-dot" });
			this.timeEl = head.createSpan({ cls: "tinyasr-time" });
			this.langEl = head.createSpan({ cls: "tinyasr-lang" });
			this.liveText = this.body.createDiv({ cls: "tinyasr-live-text" });
			this.liveText.setAttribute("aria-live", "polite");
			this.liveText.setAttribute("dir", "auto");
			this.body.createDiv({ cls: "tinyasr-hint" }).setText("Speak now. The text below is a draft; you review it before anything goes into your note.");
			const row = this.body.createDiv({ cls: "tinyasr-row" });
			new ButtonComponent(row).setButtonText("Stop and review").setCta().onClick(() => void this.controller.stop());
			new ButtonComponent(row).setButtonText("Cancel").onClick(() => void this.controller.cancel().then(() => this.close()));
		}
		this.timeEl?.setText(formatTime(s.elapsed));
		this.langEl?.setText(s.language ? languageDisplayName(s.language).name : s.status ?? "Detecting language…");
		const text = s.text + (s.partial ? (s.text ? "\n" : "") + s.partial : "");
		if (text !== this.lastRendered) {
			this.liveText.setText(text || "…");
			this.lastRendered = text;
		}
	}

	private renderWorking(s: ControllerSnapshot): void {
		if (!this.progressRow) {
			this.body.empty();
			this.liveText = null;
			this.progressRow = this.body.createDiv({ cls: "tinyasr-progress-row" });
			this.progressBar = this.progressRow.createDiv({ cls: "tinyasr-progress" }).createDiv({ cls: "tinyasr-progress-bar" });
			this.statusEl = this.progressRow.createSpan({ cls: "tinyasr-status" });
			this.liveText = this.body.createDiv({ cls: "tinyasr-live-text" });
			const row = this.body.createDiv({ cls: "tinyasr-row" });
			new ButtonComponent(row).setButtonText("Cancel").onClick(() => void this.controller.cancel().then(() => this.close()));
		}
		const pct = s.progress === null ? 0 : Math.round(s.progress * 100);
		this.progressBar?.setAttr("style", `width: ${pct}%`);
		this.statusEl?.setText(s.state === "finalizing" ? "Finishing…" : `Transcribing… ${pct}%`);
		const text = s.text || "…";
		if (text !== this.lastRendered) {
			this.liveText?.setText(text);
			this.lastRendered = text;
		}
	}

	private renderPreview(s: ControllerSnapshot): void {
		if (this.textarea) return; // the user may be editing; never re-render over their changes
		this.body.empty();
		this.liveText = null;
		const meta = this.body.createDiv({ cls: "tinyasr-meta" });
		if (s.language) meta.createSpan({ cls: "tinyasr-lang" }).setText(`Language: ${languageDisplayName(s.language).name}${s.languageDetected ? " (detected)" : ""}`);
		if (s.dropped > 0) meta.createSpan({ cls: "tinyasr-warn" }).setText(`${s.dropped} audio pieces were skipped because the device could not keep up.`);
		if (s.error) meta.createSpan({ cls: "tinyasr-warn" }).setText(s.error);
		const ta = this.body.createEl("textarea", { cls: "tinyasr-preview" });
		ta.setAttribute("dir", "auto");
		this.textarea = ta;
		ta.value = this.controller.transcriptWithTimestamps();
		ta.spellcheck = false;
		ta.addEventListener("input", () => this.resize());
		window.setTimeout(() => {
			this.resize();
			ta.focus();
		}, 10);
		this.body.createDiv({ cls: "tinyasr-hint" }).setText(
			this.hooks.targetIsOpen() ? `Inserts into: ${this.hooks.targetDescription()}` : `The note you started in (${this.hooks.targetDescription()}) is not open. Choose where to put the text.`,
		);
		const actions = this.body.createDiv({ cls: "tinyasr-actions" });
		const mk = (label: string, mode: InsertMode, cta: boolean, current: boolean) => {
			const b = new ButtonComponent(actions).setButtonText(label).onClick(() => void this.insert(mode, current));
			if (cta) b.setCta();
		};
		if (this.hooks.targetIsOpen()) {
			mk("Insert at cursor", "cursor", true, false);
			mk("Append to note", "end", false, false);
		} else {
			mk("Insert at cursor of current note", "cursor", true, true);
			mk("Append to current note", "end", false, true);
		}
		mk("Copy to clipboard", "clipboard", false, false);
		mk("New note", "newNote", false, false);
		new ButtonComponent(actions).setButtonText("Discard").onClick(() => {
			this.controller.dismissPreview();
			this.close();
		});
	}

	private resize(): void {
		const ta = this.textarea;
		if (!ta) return;
		ta.style.height = "auto";
		ta.style.height = `${Math.min(480, Math.max(140, ta.scrollHeight))}px`;
	}

	private async insert(mode: InsertMode, useCurrentNote: boolean): Promise<void> {
		const text = this.textarea?.value ?? "";
		if (!text.trim()) {
			this.controller.dismissPreview();
			this.close();
			return;
		}
		const result = await this.hooks.insert(text, mode, useCurrentNote);
		this.controller.dismissPreview();
		this.close();
		if (result) new Notice(result);
	}
}

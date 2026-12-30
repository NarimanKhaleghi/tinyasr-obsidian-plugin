/**
 * Download progress dialog: bytes received, a bar, and Cancel (spec FR-MOD-003). One instance at a time.
 */
import { ButtonComponent, Modal } from "obsidian";
import type { App } from "obsidian";
import type { InstallProgress } from "@/models/model-manager";

export class InstallProgressModal extends Modal {
	private bar: HTMLElement;
	private status: HTMLElement;
	private title: HTMLElement;
	private cancelBtn: ButtonComponent;
	private onCancel: (() => void) | null = null;

	constructor(app: App, private readonly fmt: (p: InstallProgress) => string) {
		super(app);
		this.modalEl.addClass("tinyasr-modal");
		this.modalEl.addClass("tinyasr-install");
		this.title = this.titleEl;
		this.contentEl.empty();
		const row = this.contentEl.createDiv({ cls: "tinyasr-progress-row" });
		this.bar = row.createDiv({ cls: "tinyasr-progress" }).createDiv({ cls: "tinyasr-progress-bar" });
		this.status = row.createSpan({ cls: "tinyasr-status" });
		const actions = this.contentEl.createDiv({ cls: "tinyasr-row" });
		this.cancelBtn = new ButtonComponent(actions).setButtonText("Cancel download").onClick(() => this.onCancel?.());
	}

	update(p: InstallProgress, title: string): void {
		this.titleEl.setText(title);
		this.status.setText(this.fmt(p));
		const pct = p.totalBytes ? Math.min(100, Math.round((p.receivedBytes / p.totalBytes) * 100)) : p.phase === "done" ? 100 : 0;
		this.bar.setAttr("style", `width: ${pct}%`);
		this.cancelBtn.setDisabled(p.phase !== "downloading");
	}

	set onCancelRequest(fn: (() => void) | null) {
		this.onCancel = fn;
	}

	override onClose(): void {
		this.onCancel = null;
		this.contentEl.empty();
	}
}

export function formatInstallProgress(p: InstallProgress): string {
	const mib = (n: number) => `${(n / 1048576).toFixed(1)} MB`;
	switch (p.phase) {
		case "downloading":
			return p.totalBytes ? `Downloading… ${mib(p.receivedBytes)} of ${mib(p.totalBytes)}` : `Downloading… ${mib(p.receivedBytes)}`;
		case "verifying":
			return "Verifying checksum…";
		case "storing":
			return "Saving on this device…";
		case "loading":
			return "Loading into the engine…";
		case "done":
			return "Ready";
		default:
			return "";
	}
}

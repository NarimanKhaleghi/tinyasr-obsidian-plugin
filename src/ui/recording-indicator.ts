/**
 * A small always-visible "recording" pill on top of the Obsidian UI (document.body), for desktop and mobile alike
 * (the Ribbon is desktop-only; spec §5.1.3). Tap it to stop. It pulses while recording and never shows text from
 * the transcript.
 */
export class RecordingIndicator {
	private el: HTMLElement | null = null;
	private timer: number | null = null;
	private startedAt = 0;
	private onStop: (() => void) | null = null;

	show(onStop: () => void, label = "Recording"): void {
		this.hide();
		this.onStop = onStop;
		this.startedAt = Date.now();
		const el = document.body.createDiv({ cls: "tinyasr-recording-pill" });
		el.createSpan({ cls: "tinyasr-rec-dot" });
		el.createSpan({ cls: "tinyasr-rec-label", text: label });
		const time = el.createSpan({ cls: "tinyasr-rec-time", text: "0:00" });
		el.setAttribute("role", "button");
		el.setAttribute("aria-label", "Stop dictation");
		el.addEventListener("click", () => this.onStop?.());
		this.el = el;
		this.timer = window.setInterval(() => {
			const s = Math.floor((Date.now() - this.startedAt) / 1000);
			time.setText(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
		}, 500);
	}

	hide(): void {
		if (this.timer !== null) window.clearInterval(this.timer);
		this.timer = null;
		this.el?.remove();
		this.el = null;
		this.onStop = null;
	}
}

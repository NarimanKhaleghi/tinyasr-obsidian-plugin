/**
 * Live insertion: mirrors the committed transcript into a note while the user is still speaking.
 *
 * The controller's committed text starts as a prefix of the final text and can be reflowed by tinypar at finish
 * (a `replace` event adds paragraph breaks), so we always rewrite the exact range we own rather than appending
 * deltas. If the note was closed, another pane took the file away, or the user edited inside the range, we stop
 * cleanly and report it; the plugin then falls back to the normal review window instead of corrupting text.
 */
import type { App, EditorPosition, MarkdownView } from "obsidian";
import { findMarkdownView } from "@/markdown/inserter";

export interface LiveInsertResult {
	ok: boolean;
	reason: "closed" | "edited" | null;
}

export class LiveInserter {
	private readonly app: App;
	private view: MarkdownView | null;
	private from: EditorPosition;
	private to: EditorPosition;
	private readonly prefix: string;
	private lastText = "";
	private failure: "closed" | "edited" | null = null;

	constructor(app: App, readonly path: string, start: EditorPosition) {
		this.app = app;
		const view = findMarkdownView(app, path);
		this.view = view && view.file?.path === path ? view : null;
		this.from = { line: start.line, ch: start.ch };
		this.to = { line: start.line, ch: start.ch };
		let prefix = "";
		if (this.view?.file?.path === path) {
			const editor = this.view.editor;
			const line = editor.getLine(start.line) ?? "";
			const before = line.slice(0, start.ch);
			if (before.length > 0 && !/\s$/.test(before)) prefix = " ";
		}
		this.prefix = prefix;
	}

	/** True while later updates can still be applied. */
	get alive(): boolean {
		return this.view !== null && this.failure === null;
	}

	get failureReason(): "closed" | "edited" | null {
		return this.failure;
	}

	/** What has been written into the note so far (without the automatic leading space). */
	get text(): string {
		return this.lastText;
	}

	private resolveView(): MarkdownView | null {
		if (this.view?.file?.path === this.path) return this.view;
		const view = findMarkdownView(this.app, this.path);
		return view && view.file?.path === this.path ? view : null;
	}

	update(text: string): LiveInsertResult {
		if (this.failure) return { ok: false, reason: this.failure };
		const view = this.resolveView();
		if (!view?.file || view.file.path !== this.path) {
			this.failure = "closed";
			return { ok: false, reason: "closed" };
		}
		this.view = view;
		const editor = view.editor;
		const expected = this.prefix + this.lastText;
		if (editor.getRange(this.from, this.to) !== expected) {
			this.failure = "edited";
			return { ok: false, reason: "edited" };
		}
		if (text === this.lastText) return { ok: true, reason: null };
		const next = this.prefix + text;
		const fromOffset = editor.posToOffset(this.from);
		editor.replaceRange(next, this.from, this.to);
		this.to = editor.offsetToPos(fromOffset + next.length);
		this.lastText = text;
		if (this.lastText.length > 0) {
			editor.setCursor(this.to);
			editor.scrollIntoView({ from: this.to, to: this.to });
		}
		return { ok: true, reason: null };
	}

	/** Explicit cancel: removes exactly what this session inserted, if the user has not changed it. */
	remove(): boolean {
		if (!this.view || this.failure === "edited") return false;
		const view = this.resolveView();
		if (!view?.file || view.file.path !== this.path) return false;
		const editor = view.editor;
		const expected = this.prefix + this.lastText;
		if (editor.getRange(this.from, this.to) !== expected) {
			this.failure = "edited";
			return false;
		}
		if (expected.length > 0) {
			editor.replaceRange("", this.from, this.to);
			editor.setCursor(this.from);
		}
		this.to = { line: this.from.line, ch: this.from.ch };
		this.lastText = "";
		return true;
	}
}

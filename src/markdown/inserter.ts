/**
 * Inserting text into Markdown through Obsidian's public Editor/Vault APIs only (spec §5.5, §11.3, §14).
 * The transcript is inserted as plain text: no Markdown or HTML in it is interpreted by the plugin, and a
 * selection is never overwritten — text goes in at the cursor, which replaces nothing.
 */
import { MarkdownView, TFolder, normalizePath } from "obsidian";
import type { App, TFile } from "obsidian";

export type InsertResult = { kind: "cursor" | "end" | "clipboard" | "newNote" | "discarded"; path?: string };

export interface InsertOptions {
	mode: "cursor" | "end" | "clipboard" | "newNote";
	/** The note the dictation started in (may no longer be open). */
	targetPath: string | null;
	targetCursor: { line: number; ch: number } | null;
	newNoteName: string;
	newNoteFolder: string;
}

/** An open Markdown view showing `path` (the most recent one first), or null. */
export function findMarkdownView(app: App, path: string | null): MarkdownView | null {
	const active = app.workspace.activeLeaf?.view;
	if (active instanceof MarkdownView && active.file && (!path || active.file.path === path)) return active;
	const recent = app.workspace.getMostRecentLeaf?.()?.view;
	if (recent instanceof MarkdownView && recent.file && (!path || recent.file.path === path)) return recent;
	for (const leaf of app.workspace.getLeavesOfType("markdown")) {
		const v = leaf.view;
		if (v instanceof MarkdownView && v.file && (!path || v.file.path === path)) return v;
	}
	return null;
}

/** The Markdown note the user is looking at, even when focus is inside a sidebar panel. */
export function activeMarkdownView(app: App): MarkdownView | null {
	const active = app.workspace.activeLeaf?.view;
	if (active instanceof MarkdownView && active.file) return active;
	const recent = app.workspace.getMostRecentLeaf?.()?.view;
	if (recent instanceof MarkdownView && recent.file) return recent;
	for (const leaf of app.workspace.getLeavesOfType("markdown")) {
		const v = leaf.view;
		if (v instanceof MarkdownView && v.file) return v;
	}
	return null;
}

export async function insertTranscript(app: App, text: string, options: InsertOptions, openFile: (f: TFile) => void): Promise<InsertResult> {
	const clean = text.replace(/\s+$/, "");
	switch (options.mode) {
		case "clipboard": {
			await navigator.clipboard.writeText(clean);
			return { kind: "clipboard" };
		}
		case "newNote": {
			let parent: TFolder = app.vault.getRoot();
			const folder = options.newNoteFolder.trim();
			if (folder) {
				const existing = app.vault.getAbstractFileByPath(folder);
				if (existing instanceof TFolder) parent = existing;
				else if (!existing) parent = await app.vault.createFolder(folder).catch(() => app.vault.getRoot());
			}
			const base = renderNoteName(options.newNoteName);
			let path = normalizePath(`${parent.path ? parent.path + "/" : ""}${base}.md`);
			for (let n = 2; app.vault.getAbstractFileByPath(path); n++) path = normalizePath(`${parent.path ? parent.path + "/" : ""}${base} (${n}).md`);
			const file = await app.vault.create(path, `${clean}\n`);
			openFile(file);
			return { kind: "newNote", path: file.path };
		}
		case "cursor":
		case "end": {
			const view = findMarkdownView(app, options.targetPath);
			if (!view?.file) return { kind: "discarded" };
			const editor = view.editor;
			if (options.mode === "end") {
				const last = editor.lastLine();
				const ch = editor.getLine(last).length;
				editor.replaceRange((ch > 0 ? "\n\n" : "") + clean, { line: last, ch });
				editor.setCursor({ line: editor.lastLine(), ch: editor.getLine(editor.lastLine()).length });
			} else {
				const pos = options.targetCursor ?? editor.getCursor();
				const line = Math.max(0, Math.min(pos.line, editor.lastLine()));
				const ch = Math.max(0, Math.min(pos.ch, editor.getLine(line).length));
				const needsSpace = ch > 0 && !/\s$/.test(editor.getLine(line).slice(0, ch));
				editor.replaceRange((needsSpace ? " " : "") + clean, { line, ch });
				editor.setCursor({ line, ch: Math.min(editor.getLine(line).length, ch + clean.length + (needsSpace ? 1 : 0)) });
			}
			return { kind: options.mode, path: view.file.path };
		}
		default:
			return { kind: "discarded" };
	}
}

/** "Dictation {{date}} {{time}}" → a file-safe name. */
export function renderNoteName(template: string, now = new Date()): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	const time = `${pad(now.getHours())}-${pad(now.getMinutes())}`;
	const name = (template || "Dictation {{date}}").replace(/\{\{\s*date\s*\}\}/g, date).replace(/\{\{\s*time\s*\}\}/g, time).replace(/[\\/:*?"<>|]/g, "-").trim();
	return name || `Dictation ${date}`;
}

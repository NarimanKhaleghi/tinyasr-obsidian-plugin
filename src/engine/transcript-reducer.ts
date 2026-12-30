/**
 * Turns TinyASR streaming events into a stable transcript. Pure; no DOM, no engine.
 *
 * Semantics (include/tinyasr.h, ABI 10):
 *  - commit  → append final words to the current paragraph
 *  - replace → at finish (tinypar): REPLACES every committed word of the session
 *  - partial → the words not final yet; each partial replaces the previous one
 *  - eou     → informational (sentence boundary at a pause); no text change
 *
 * Text rules: a space before each word unless it is `join`ed to the previous one; a `join` word whose text is
 * "\n" or "\n\n" (tinypar) breaks the line / paragraph instead of printing.
 */
import type { TinyAsrEvent, TranscriptSnapshot, Word } from "@/types/engine";

export class TranscriptReducer {
	private paragraphs: Word[][] = [[]];
	private open: Word[] = [];
	private tail: Word[] = [];
	private lastEnd = 0;

	reset(): void {
		this.paragraphs = [[]];
		this.open = [];
		this.tail = [];
		this.lastEnd = 0;
	}

	apply(events: readonly TinyAsrEvent[]): void {
		for (const e of events) this.applyOne(e);
	}

	applyOne(e: TinyAsrEvent): void {
		switch (e.type) {
			case "commit":
				this.appendCommitted(e.words);
				this.open = [];
				this.tail = [];
				break;
			case "replace":
				this.paragraphs = [[]];
				this.lastEnd = 0;
				this.appendCommitted(e.words);
				this.open = [];
				this.tail = [];
				break;
			case "partial":
				this.open = e.open ?? [];
				this.tail = e.tail ?? [];
				break;
			case "eou":
				break;
			default:
				break;
		}
	}

	private appendCommitted(words: readonly Word[]): void {
		for (const w of words) {
			if (!w || typeof w.text !== "string") continue;
			if (w.join && (w.text === "\n" || w.text === "\n\n")) {
				if (w.text === "\n\n") this.paragraphs.push([]);
				else this.paragraphs[this.paragraphs.length - 1]?.push(w);
				continue;
			}
			this.paragraphs[this.paragraphs.length - 1]?.push({ text: w.text, start: w.start, end: w.end, join: w.join });
			if (typeof w.end === "number" && w.end > this.lastEnd) this.lastEnd = w.end;
		}
	}

	snapshot(): TranscriptSnapshot {
		const committed = this.paragraphs.map(p => wordsToText(p)).filter(t => t.length > 0);
		const partial = wordsToText(this.open.concat(this.tail));
		const text = committed.join("\n\n");
		const partialText = partial.trim();
		return {
			paragraphs: this.paragraphs.map(p => p.slice()),
			partialOpen: this.open.slice(),
			partialTail: this.tail.slice(),
			text,
			textWithPartial: partialText ? (text ? `${text}\n\n${partialText}` : partialText) : text,
			wordCount: this.paragraphs.reduce((n, p) => n + p.length, 0),
			duration: this.lastEnd,
		};
	}

	private tailEndsWithEllipsis(): boolean {
		return this.tail.length > 0 && this.tail[this.tail.length - 1]?.text?.endsWith("...") === true;
	}
}

/** Joins words into text: a space before each word unless it joins the previous one. Line breaks ("\n") are emitted as-is and suppress the next space. */
export function wordsToText(words: readonly Word[]): string {
	let out = "";
	let prev: Word | null = null;
	for (const w of words) {
		if (!w || typeof w.text !== "string") continue;
		if (w.text === "\n") {
			out += "\n";
			prev = w;
			continue;
		}
		const afterBreak = prev !== null && prev.text === "\n";
		if (out.length > 0 && !afterBreak && !(w.join && prev)) out += " ";
		out += w.text;
		prev = w;
	}
	return out;
}

/** File pieces ({"text","start","end","join"}) are words: joined with the same spacing rules as live commits. */
export function filePiecesToText(pieces: readonly Word[]): string {
	return wordsToText(pieces);
}

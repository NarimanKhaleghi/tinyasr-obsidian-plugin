import { describe, expect, it } from "vitest";
import { filePiecesToText, TranscriptReducer, wordsToText } from "@/engine/transcript-reducer";
import type { TinyAsrEvent, Word } from "@/types/engine";

const w = (text: string, start = 0, end = 1, join = false): Word => ({ text, start, end, join });

describe("TranscriptReducer", () => {
	it("appends committed words with spaces", () => {
		const r = new TranscriptReducer();
		r.apply([{ type: "commit", words: [w("Hello,"), w("world.")] }]);
		expect(r.snapshot().text).toBe("Hello, world.");
		expect(r.snapshot().wordCount).toBe(2);
	});

	it("a partial is shown after the committed text and replaced by the next partial", () => {
		const r = new TranscriptReducer();
		r.apply([{ type: "commit", words: [w("Hi.")] }]);
		r.apply([{ type: "partial", open: [w("How")], tail: [w("are")] }]);
		expect(r.snapshot().text).toBe("Hi.");
		expect(r.snapshot().textWithPartial).toBe("Hi.\n\nHow are");
		r.apply([{ type: "partial", open: [w("How")], tail: [w("are you")] }]);
		expect(r.snapshot().textWithPartial).toBe("Hi.\n\nHow are you");
	});

	it("a commit clears the partial (no duplicated words)", () => {
		const r = new TranscriptReducer();
		r.apply([{ type: "partial", open: [w("How")], tail: [w("are")] }]);
		r.apply([{ type: "commit", words: [w("How"), w("are"), w("you?")] }]);
		const s = r.snapshot();
		expect(s.text).toBe("How are you?");
		expect(s.textWithPartial).toBe("How are you?");
	});

	it("replace overwrites the whole committed transcript (tinypar second pass)", () => {
		const r = new TranscriptReducer();
		r.apply([{ type: "commit", words: [w("one"), w("two")] }, { type: "commit", words: [w("three")] }]);
		expect(r.snapshot().text).toBe("one two three");
		r.apply([{ type: "replace", words: [w("One"), w("two."), { ...w("\n\n"), join: true }, w("Three.")] }]);
		const s = r.snapshot();
		expect(s.text).toBe("One two.\n\nThree.");
		expect(s.wordCount).toBe(3);
	});

	it("eou events do not change the text", () => {
		const r = new TranscriptReducer();
		r.apply([{ type: "commit", words: [w("Done.")] }, { type: "eou", at: 1.2, p: 0.9 }]);
		expect(r.snapshot().text).toBe("Done.");
	});

	it("a trailing '...' on the tail is kept as spoken (cut off mid-thought)", () => {
		const r = new TranscriptReducer();
		r.apply([{ type: "partial", open: [w("I")], tail: [w("think...")] }]);
		expect(r.snapshot().textWithPartial).toBe("I think...");
	});

	it("join words attach without a space; line breaks become newlines", () => {
		const r = new TranscriptReducer();
		r.apply([{ type: "commit", words: [w("a"), w("b", 0, 1, true), { ...w("\n"), join: true }, w("c")] }]);
		expect(r.snapshot().text).toBe("ab\nc");
	});

	it("ignore malformed entries", () => {
		const r = new TranscriptReducer();
		r.apply([{ type: "commit", words: [{ text: 42 as unknown as string, start: 0, end: 1 }, null as unknown as Word, w("ok")] }]);
		expect(r.snapshot().text).toBe("ok");
	});

	it("reset empties everything", () => {
		const r = new TranscriptReducer();
		r.apply([{ type: "commit", words: [w("x")] }]);
		r.reset();
		expect(r.snapshot().text).toBe("");
		expect(r.snapshot().wordCount).toBe(0);
	});

	it("tracks the duration of committed speech", () => {
		const r = new TranscriptReducer();
		r.apply([{ type: "commit", words: [w("a", 0, 0.5), w("b", 0.5, 2.5)] }]);
		expect(r.snapshot().duration).toBe(2.5);
	});
});

describe("wordsToText / filePiecesToText", () => {
	it("joins words", () => {
		expect(wordsToText([w("a"), w("b")])).toBe("a b");
		expect(wordsToText([])).toBe("");
	});
	it("joins file pieces like words (the engine returns them without spaces)", () => {
		expect(filePiecesToText([w("Hello,"), w("world.")])).toBe("Hello, world.");
		expect(filePiecesToText([w("Hello,"), w("world.", 0, 1, true)])).toBe("Hello,world.");
	});
	it("accepts every event type of ABI 10", () => {
		const events: TinyAsrEvent[] = [
			{ type: "commit", words: [] },
			{ type: "replace", words: [] },
			{ type: "partial", open: [], tail: [] },
			{ type: "eou", at: 0, p: 0.5 },
		];
		expect(events.length).toBe(4);
	});
});

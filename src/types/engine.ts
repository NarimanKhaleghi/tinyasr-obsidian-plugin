/**
 * Engine-level types, transcribed from include/tinyasr.h (ABI 10) at the pinned upstream commit.
 * They are engine-shaped; the plugin's own transcript model lives in transcript-reducer.ts.
 */

export interface Word {
	text: string;
	start: number;
	end: number;
	/** True when the word is joined to the previous one without a space (e.g. Khmer syllables, "\n" / "\n\n" paragraph words). */
	join?: boolean;
}

export type TinyAsrEvent =
	/** Final words, appended to the committed transcript. */
	| { type: "commit"; words: Word[] }
	/** At finish with tinypar loaded: replaces all committed words of the session with full-context paragraphs. */
	| { type: "replace"; words: Word[] }
	/** Words not final yet; replaces the previous partial. In a pause the end-of-turn head may end the last word with "..." */
	| { type: "partial"; open: Word[]; tail: Word[] }
	/** The end-of-turn head at a pause (> 0.5: the sentence ends). */
	| { type: "eou"; at: number; p: number };

/** One ready piece of a file transcription: {"text","start","end"} in seconds (plus "join" like a word, and "\n"/"\n\n" paragraph words when tinypar is set). */
export type FilePiece = Word;

export interface TranscriptWord extends Word {
	/** 0-based paragraph index the word belongs to. */
	paragraph: number;
}

export interface TranscriptSnapshot {
	/** Final paragraphs (each an array of words). */
	paragraphs: Word[][];
	/** Current non-final words (replace on every partial). */
	partialOpen: Word[];
	partialTail: Word[];
	/** Plain text of the committed transcript, paragraphs separated by blank lines. */
	text: string;
	/** Plain text including the current partial. */
	textWithPartial: string;
	/** Number of words committed. */
	wordCount: number;
	/** Seconds of speech covered by committed words (end of the last word), 0 when empty. */
	duration: number;
}

/**
 * Language picker (FuzzySuggestModal over the catalog) — searches English names, native names and codes.
 */
import { FuzzySuggestModal } from "obsidian";
import type { App, FuzzyMatch } from "obsidian";
import { allAsrCodes, languageDisplayName } from "@/models/catalog";

export class LanguageSuggestModal extends FuzzySuggestModal<string> {
	private readonly onPick: (code: string) => void;

	constructor(app: App, onPick: (code: string) => void, title = "Choose a language") {
		super(app);
		this.onPick = onPick;
		this.setPlaceholder("Search a language…");
		this.setInstructions([{ command: "", purpose: `${allAsrCodes().length} languages available` }]);
		this.titleEl.setText(title);
		this.modalEl.addClass("tinyasr-modal");
	}

	getItems(): string[] {
		return allAsrCodes();
	}

	getItemText(code: string): string {
		const n = languageDisplayName(code);
		return `${n.name} ${n.nativeName} ${code} ${n.note ?? ""}`;
	}

	onChooseItem(code: string): void {
		this.onPick(code);
	}

	override renderSuggestion(item: FuzzyMatch<string>, el: HTMLElement): void {
		super.renderSuggestion(item, el);
		const n = languageDisplayName(item.item);
		el.empty();
		el.createSpan({ cls: "tinyasr-lang-native", text: n.nativeName });
		if (n.name !== n.nativeName) el.createSpan({ cls: "tinyasr-lang-en", text: ` · ${n.name}` });
		el.createSpan({ cls: "tinyasr-lang-code", text: ` ${item.item}` });
		if (n.note) el.createDiv({ cls: "tinyasr-lang-note", text: n.note });
	}
}

/**
 * Language and model manager (spec FR-MOD-001…009, §9.2): every language of the pinned catalog, searchable by
 * English or native name or code, with its pack, download size and install state; install, delete, change the
 * pack used for a language, and the auxiliary models (language identification, paragraphing).
 */
import { ButtonComponent, DropdownComponent, ExtraButtonComponent, Modal, Notice, SearchComponent } from "obsidian";
import type { App } from "obsidian";
import {
	allAsrCodes,
	CATALOG,
	defaultPackFor,
	languageDisplayName,
	lidUntranscribableCodes,
	packsForLanguage,
	packById,
} from "@/models/catalog";
import type { InstalledAssetInfo, ModelManager } from "@/models/model-manager";
import type { TinyAsrSettings } from "@/settings/settings";

export interface ModelManagerHooks {
	settings(): TinyAsrSettings;
	models(): ModelManager;
	saveSettings(): Promise<void>;
	installPack(packId: string): Promise<void>;
	deletePack(packId: string): Promise<void>;
	installLid(): Promise<void>;
	installPara(): Promise<void>;
	refresh(): Promise<void>;
}

const mib = (n: number) => `${(n / 1048576).toFixed(1)} MB`;

export class ModelManagerModal extends Modal {
	private readonly hooks: ModelManagerHooks;
	private list!: HTMLElement;
	private search!: SearchComponent;
	private installed = new Map<string, InstalledAssetInfo>();
	private footer!: HTMLElement;
	private query = "";

	constructor(app: App, hooks: ModelManagerHooks) {
		super(app);
		this.hooks = hooks;
		this.modalEl.addClass("tinyasr-modal");
		this.modalEl.addClass("tinyasr-models");
	}

	override async onOpen(): Promise<void> {
		this.titleEl.setText("TinyASR models");
		await this.refresh();
	}

	override onClose(): void {
		this.contentEl.empty();
	}

	async refresh(): Promise<void> {
		this.installed = new Map((await this.hooks.models().listInstalled()).map(a => [a.id, a]));
		this.contentEl.empty();
		const searchRow = this.contentEl.createDiv({ cls: "tinyasr-search" });
		this.search = new SearchComponent(searchRow).setPlaceholder("Search a language (English, native name or code)").onChange(v => {
			this.query = v.trim().toLowerCase();
			this.renderList();
		});
		this.list = this.contentEl.createDiv({ cls: "tinyasr-model-list" });
		this.renderList();
		this.footer = this.contentEl.createDiv({ cls: "tinyasr-model-footer" });
		await this.renderFooter();
	}

	private renderList(): void {
		this.list.empty();
		const q = this.query;
		const codes = allAsrCodes().filter(code => {
			if (!q) return true;
			const n = languageDisplayName(code);
			return code.toLowerCase().includes(q) || n.name.toLowerCase().includes(q) || n.nativeName.toLowerCase().includes(q) || (n.note ?? "").toLowerCase().includes(q);
		});
		if (!codes.length) this.list.createDiv({ cls: "tinyasr-hint" }).setText("No language matches.");
		for (const code of codes) this.renderLanguage(code);
	}

	private renderLanguage(code: string): void {
		const n = languageDisplayName(code);
		const packs = packsForLanguage(code);
		const chosen = this.hooks.settings().packChoice[code] ?? packs[0]?.modelId;
		const pack = chosen ? packById(chosen) : undefined;
		if (!pack) return;
		const state = this.installed.get(`pack:${pack.modelId}`);
		const row = this.list.createDiv({ cls: "tinyasr-model-row" });
		const main = row.createDiv({ cls: "tinyasr-model-main" });
		const name = main.createDiv({ cls: "tinyasr-model-name" });
		name.createSpan({ cls: "tinyasr-lang-native", text: n.nativeName });
		if (n.name !== n.nativeName) name.createSpan({ cls: "tinyasr-lang-en", text: ` · ${n.name}` });
		name.createSpan({ cls: "tinyasr-lang-code", text: ` ${code}` });
		const sub = main.createDiv({ cls: "tinyasr-model-sub" });
		const others = packs.length - 1;
		sub.setText(
			`${mib(pack.compressedBytes)} · ${pack.languages.length === 1 ? "single-language model" : `${pack.languages.length} languages: ${pack.languages.map(l => l.code).join(", ")}`}` +
				(others > 0 ? ` · ${others} other model${others > 1 ? "s" : ""} available` : "") +
				(state ? ` · installed${state.loaded ? " and loaded" : ""}` : " · not installed") +
				(n.note ? ` · ${n.note}` : ""),
		);
		const actions = row.createDiv({ cls: "tinyasr-model-actions" });
		if (packs.length > 1) {
			const dd = new DropdownComponent(actions);
			for (const p of packs) dd.addOption(p.modelId, `${p.modelId} (${mib(p.compressedBytes)})`);
			dd.setValue(pack.modelId);
			dd.onChange(async v => {
				this.hooks.settings().packChoice[code] = v;
				await this.hooks.saveSettings();
				await this.refresh();
			});
		}
		if (state) {
			new ExtraButtonComponent(actions).setIcon("trash-2").setTooltip("Delete this model").onClick(async () => {
				await this.hooks.deletePack(pack.modelId);
				new Notice(`Deleted ${pack.modelId}`);
				await this.refresh();
			});
		} else {
			const dlBtn = new ButtonComponent(actions).setButtonText(`Download ${mib(pack.compressedBytes)}`).onClick(async () => {
				await this.hooks.installPack(pack.modelId);
				await this.refresh();
			});
			if (!this.installed.size) dlBtn.setCta();
		}
	}

	private async renderFooter(): Promise<void> {
		this.footer.empty();
		const used = await this.hooks.models().storedBytes();
		const s = this.hooks.settings();
		const aux = this.footer.createDiv({ cls: "tinyasr-aux" });
		// language identification
		const lid = this.installed.get("lid");
		const lidRow = aux.createDiv({ cls: "tinyasr-model-row" });
		lidRow.createDiv({ cls: "tinyasr-model-main" }, m => {
			m.createDiv({ cls: "tinyasr-model-name", text: `Automatic language detection (tinylid, ${mib(CATALOG.auxiliary.lid.bytes)})` });
			m.createDiv({ cls: "tinyasr-model-sub", text: lid ? `installed${lid.loaded ? " and loaded" : ""} · needed for “Automatic” language mode` : "not installed · needed for “Automatic” language mode" });
		});
		const lidActions = lidRow.createDiv({ cls: "tinyasr-model-actions" });
		if (lid) new ExtraButtonComponent(lidActions).setIcon("trash-2").setTooltip("Delete").onClick(async () => { await this.hooks.deletePack("lid"); await this.refresh(); });
		else new ButtonComponent(lidActions).setButtonText("Download").onClick(async () => { await this.hooks.installLid(); await this.refresh(); });
		// paragraph model
		const para = this.installed.get("para");
		const paraRow = aux.createDiv({ cls: "tinyasr-model-row" });
		paraRow.createDiv({ cls: "tinyasr-model-main" }, m => {
			m.createDiv({ cls: "tinyasr-model-name", text: `Paragraph formatting (tinypar, ${mib(CATALOG.auxiliary.para.bytes)})` });
			m.createDiv({ cls: "tinyasr-model-sub", text: `${para ? "installed" : "not installed"} · ${s.paragraphs ? "paragraphing is on; it downloads on first use" : "paragraphing is off"}` });
		});
		const paraActions = paraRow.createDiv({ cls: "tinyasr-model-actions" });
		if (para) new ExtraButtonComponent(paraActions).setIcon("trash-2").setTooltip("Delete").onClick(async () => { await this.hooks.deletePack("para"); await this.refresh(); });
		else new ButtonComponent(paraActions).setButtonText("Download").onClick(async () => { await this.hooks.installPara(); await this.refresh(); });

		const info = this.footer.createDiv({ cls: "tinyasr-hint" });
		info.setText(
			`Models on this device: ${mib(used)}. Pinned TinyASR ${CATALOG.tinyAsrCommit.slice(0, 10)} · ${CATALOG.stats.modelCount} models, ${CATALOG.stats.asrLanguageCount} languages.` +
				(lidUntranscribableCodes().length ? ` tinylid can recognise ${lidUntranscribableCodes().length} languages no model transcribes yet (${lidUntranscribableCodes().join(", ")}).` : ""),
		);
	}
}

export { defaultPackFor };

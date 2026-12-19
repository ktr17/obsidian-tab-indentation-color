import { App, Plugin, PluginSettingTab, Setting } from "obsidian";
import { Extension, Facet, RangeSetBuilder } from "@codemirror/state";
import {
	Decoration,
	DecorationSet,
	EditorView,
	ViewPlugin,
	ViewUpdate,
} from "@codemirror/view";

// レベルごとの色数。設定画面もこの数だけ色を編集できるようにする
const DEFAULT_COLORS = [
	"#e06c75",
	"#e5c07b",
	"#98c379",
	"#56b6c2",
	"#61afef",
	"#c678dd",
];

type IndentStyle = "background" | "line";

interface TabIndentationColorSettings {
	style: IndentStyle;
	// タブではなくスペースでインデントしている場合、何文字で1レベルとみなすか
	spacesPerLevel: number;
	colors: string[];
	// 「縦線（バー）」スタイル選択時の線の太さ(px)
	lineWidth: number;
}

const DEFAULT_SETTINGS: TabIndentationColorSettings = {
	style: "background",
	spacesPerLevel: 4,
	colors: DEFAULT_COLORS,
	lineWidth: 2,
};

// 行頭のインデント単位（タブ1文字、またはspacesPerLevel個のスペース）の範囲一覧を返す
function getIndentUnits(
	lineText: string,
	spacesPerLevel: number
): { from: number; to: number }[] {
	const units: { from: number; to: number }[] = [];
	let i = 0;
	let spaceRunStart = -1;
	let spaceCount = 0;

	while (i < lineText.length) {
		const ch = lineText[i];
		if (ch === "\t") {
			units.push({ from: i, to: i + 1 });
			spaceRunStart = -1;
			spaceCount = 0;
			i++;
		} else if (ch === " ") {
			if (spaceRunStart === -1) spaceRunStart = i;
			spaceCount++;
			if (spaceCount === spacesPerLevel) {
				units.push({ from: spaceRunStart, to: i + 1 });
				spaceRunStart = -1;
				spaceCount = 0;
			}
			i++;
		} else {
			break;
		}
	}
	return units;
}

// spacesPerLevelをCodeMirror側のエディタ拡張に渡すためのFacet
const spacesPerLevelFacet = Facet.define<number, number>({
	combine: (values) =>
		values.length ? values[values.length - 1] : DEFAULT_SETTINGS.spacesPerLevel,
});

function buildDecorations(view: EditorView): DecorationSet {
	const spacesPerLevel = view.state.facet(spacesPerLevelFacet);
	const builder = new RangeSetBuilder<Decoration>();

	for (const { from, to } of view.visibleRanges) {
		let pos = from;
		while (pos <= to) {
			const line = view.state.doc.lineAt(pos);
			const units = getIndentUnits(line.text, spacesPerLevel);
			units.forEach((unit, level) => {
				const colorIndex = level % DEFAULT_COLORS.length;
				builder.add(
					line.from + unit.from,
					line.from + unit.to,
					Decoration.mark({
						class: `tab-indentation-color-unit tab-indentation-color-level-${colorIndex}`,
					})
				);
			});
			pos = line.to + 1;
		}
	}
	return builder.finish();
}

const indentHighlightPlugin = ViewPlugin.fromClass(
	class {
		decorations: DecorationSet;
		constructor(view: EditorView) {
			this.decorations = buildDecorations(view);
		}
		update(update: ViewUpdate) {
			if (update.docChanged || update.viewportChanged) {
				this.decorations = buildDecorations(update.view);
			}
		}
	},
	{
		decorations: (v) => v.decorations,
	}
);

export default class TabIndentationColorPlugin extends Plugin {
	settings: TabIndentationColorSettings;
	// 配列への参照を保持し、中身を書き換えてからupdateOptions()を呼ぶことで
	// エディタ拡張を動的に再構成できる（Obsidianプラグイン開発の定石）
	private editorExtensions: Extension[] = [];
	private styleEl: HTMLStyleElement;

	async onload() {
		await this.loadSettings();

		this.registerEditorExtension(this.editorExtensions);
		this.rebuildEditorExtensions();

		this.styleEl = document.createElement("style");
		document.head.appendChild(this.styleEl);
		this.applyCssVariables();

		this.addSettingTab(new TabIndentationColorSettingTab(this.app, this));
	}

	onunload() {
		this.styleEl?.remove();
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	// spacesPerLevelの変更はデコレーションの再計算が必要なため、拡張ごと作り直す
	rebuildEditorExtensions() {
		this.editorExtensions.length = 0;
		this.editorExtensions.push(
			spacesPerLevelFacet.of(this.settings.spacesPerLevel),
			indentHighlightPlugin
		);
		this.app.workspace.updateOptions();
	}

	// 色やスタイルの変更はCSS変数の書き換えだけで反映できる（エディタ再構成は不要）
	applyCssVariables() {
		const colorVars = this.settings.colors
			.map((c, i) => `--tab-indentation-color-${i}: ${c};`)
			.join("\n");
		const styleRule =
			this.settings.style === "line"
				? this.lineStyleCss()
				: this.backgroundStyleCss();

		this.styleEl.textContent = `
:root {
${colorVars}
	--tab-indentation-color-line-width: ${this.settings.lineWidth}px;
}
${styleRule}
`;
	}

	private backgroundStyleCss(): string {
		return this.settings.colors
			.map(
				(_, i) =>
					`.tab-indentation-color-level-${i} { background-color: var(--tab-indentation-color-${i}); opacity: 0.35; }`
			)
			.join("\n");
	}

	private lineStyleCss(): string {
		return this.settings.colors
			.map(
				(_, i) =>
					`.tab-indentation-color-level-${i} { border-left: var(--tab-indentation-color-line-width) solid var(--tab-indentation-color-${i}); }`
			)
			.join("\n");
	}
}

class TabIndentationColorSettingTab extends PluginSettingTab {
	plugin: TabIndentationColorPlugin;

	constructor(app: App, plugin: TabIndentationColorPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName("表示スタイル")
			.setDesc("インデントを背景色で塗りつぶすか、縦線（バー）で表示するかを選べます")
			.addDropdown((drop) =>
				drop
					.addOption("background", "背景色")
					.addOption("line", "縦線（バー）")
					.setValue(this.plugin.settings.style)
					.onChange(async (value) => {
						this.plugin.settings.style = value as IndentStyle;
						await this.plugin.saveSettings();
						this.plugin.applyCssVariables();
					})
			);

		new Setting(containerEl)
			.setName("スペース換算のインデント幅")
			.setDesc("タブの代わりにスペースでインデントしている場合、何文字で1レベルとみなすか")
			.addSlider((slider) =>
				slider
					.setLimits(2, 8, 1)
					.setValue(this.plugin.settings.spacesPerLevel)
					.setDynamicTooltip()
					.onChange(async (value) => {
						this.plugin.settings.spacesPerLevel = value;
						await this.plugin.saveSettings();
						this.plugin.rebuildEditorExtensions();
					})
			);

		new Setting(containerEl)
			.setName("縦線の太さ(px)")
			.setDesc("「縦線（バー）」スタイル選択時の線の太さ")
			.addSlider((slider) =>
				slider
					.setLimits(1, 6, 1)
					.setValue(this.plugin.settings.lineWidth)
					.setDynamicTooltip()
					.onChange(async (value) => {
						this.plugin.settings.lineWidth = value;
						await this.plugin.saveSettings();
						this.plugin.applyCssVariables();
					})
			);

		containerEl.createEl("h3", { text: "インデントレベルごとの色" });
		this.plugin.settings.colors.forEach((color, index) => {
			new Setting(containerEl).setName(`レベル ${index + 1}`).addColorPicker((picker) =>
				picker.setValue(color).onChange(async (value) => {
					this.plugin.settings.colors[index] = value;
					await this.plugin.saveSettings();
					this.plugin.applyCssVariables();
				})
			);
		});
	}
}

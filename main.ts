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
	// この文字列を含む見出しの直下〜次の見出しの手前までだけ色付けする。空文字なら全文書が対象
	callTreeHeadingKeyword: string;
	// 「UX.Mel.ClassName.MethodName()」のような行で、最後の「.」より後ろの識別子（関数名）に付ける色
	functionNameColor: string;
	// 関数名を太字にするかどうか
	functionNameBold: boolean;
}

const DEFAULT_SETTINGS: TabIndentationColorSettings = {
	style: "background",
	spacesPerLevel: 4,
	colors: DEFAULT_COLORS,
	lineWidth: 2,
	callTreeHeadingKeyword: "コールツリー",
	functionNameColor: "#d19a66",
	functionNameBold: false,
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

// コールツリー用見出しキーワードをCodeMirror側のエディタ拡張に渡すためのFacet
const callTreeHeadingKeywordFacet = Facet.define<string, string>({
	combine: (values) =>
		values.length ? values[values.length - 1] : DEFAULT_SETTINGS.callTreeHeadingKeyword,
});

const HEADING_RE = /^#{1,6}\s/;

// keywordを含む見出し〜次の見出し（レベル問わず）の手前までを色付け対象の範囲として返す。
// keywordが空文字なら文書全体を対象にする（null）
function getCallTreeScopes(
	view: EditorView,
	keyword: string
): { from: number; to: number }[] | null {
	if (!keyword) return null;

	const scopes: { from: number; to: number }[] = [];
	const doc = view.state.doc;
	let scopeStart = -1;

	for (let i = 1; i <= doc.lines; i++) {
		const line = doc.line(i);
		if (HEADING_RE.test(line.text)) {
			if (scopeStart !== -1) {
				scopes.push({ from: scopeStart, to: line.from - 1 });
				scopeStart = -1;
			}
			if (line.text.includes(keyword)) {
				scopeStart = line.from;
			}
		}
	}
	if (scopeStart !== -1) {
		scopes.push({ from: scopeStart, to: doc.length });
	}
	return scopes;
}

// 行本体（インデントを除いた部分）のうち、最後の「.」より後ろの識別子（括弧の手前まで）の範囲を返す。
// 「UX.Mel.ClassName.MethodName()」なら MethodName の部分
function getFunctionNameRange(
	lineText: string,
	bodyFrom: number
): { from: number; to: number } | null {
	const body = lineText.slice(bodyFrom);
	const lastDot = body.lastIndexOf(".");
	if (lastDot === -1) return null;

	const afterDot = body.slice(lastDot + 1);
	const match = afterDot.match(/^[A-Za-z0-9_]+/);
	if (!match) return null;

	const start = bodyFrom + lastDot + 1;
	return { from: start, to: start + match[0].length };
}

function buildDecorations(view: EditorView): DecorationSet {
	const spacesPerLevel = view.state.facet(spacesPerLevelFacet);
	const keyword = view.state.facet(callTreeHeadingKeywordFacet);
	const scopes = getCallTreeScopes(view, keyword);
	const builder = new RangeSetBuilder<Decoration>();

	for (const { from, to } of view.visibleRanges) {
		let pos = from;
		while (pos <= to) {
			const line = view.state.doc.lineAt(pos);
			if (scopes === null || scopes.some((s) => line.from >= s.from && line.from <= s.to)) {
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

				const bodyFrom = units.length ? units[units.length - 1].to : 0;
				const fnRange = getFunctionNameRange(line.text, bodyFrom);
				if (fnRange) {
					builder.add(
						line.from + fnRange.from,
						line.from + fnRange.to,
						Decoration.mark({ class: "tab-indentation-color-function-name" })
					);
				}
			}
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

	// spacesPerLevelやキーワードの変更はデコレーションの再計算が必要なため、拡張ごと作り直す
	rebuildEditorExtensions() {
		this.editorExtensions.length = 0;
		this.editorExtensions.push(
			spacesPerLevelFacet.of(this.settings.spacesPerLevel),
			callTreeHeadingKeywordFacet.of(this.settings.callTreeHeadingKeyword),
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
	--tab-indentation-color-function-name: ${this.settings.functionNameColor};
}
${styleRule}
.tab-indentation-color-function-name {
	color: var(--tab-indentation-color-function-name);
	${this.settings.functionNameBold ? "font-weight: bold;" : ""}
}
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
			.setName("コールツリー用見出しキーワード")
			.setDesc(
				"このキーワードを含む見出し〜次の見出し（レベル問わず）の手前までだけ色付けします。空欄にすると文書全体が対象になります"
			)
			.addText((text) =>
				text
					.setValue(this.plugin.settings.callTreeHeadingKeyword)
					.onChange(async (value) => {
						this.plugin.settings.callTreeHeadingKeyword = value;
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

		new Setting(containerEl)
			.setName("関数名の強調色")
			.setDesc(
				'コールツリー範囲内の行で「UX.Mel.ClassName.MethodName()」のように最後の「.」より後ろにある識別子（関数名）に付ける色'
			)
			.addColorPicker((picker) =>
				picker.setValue(this.plugin.settings.functionNameColor).onChange(async (value) => {
					this.plugin.settings.functionNameColor = value;
					await this.plugin.saveSettings();
					this.plugin.applyCssVariables();
				})
			);

		new Setting(containerEl)
			.setName("関数名を太字にする")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.functionNameBold).onChange(async (value) => {
					this.plugin.settings.functionNameBold = value;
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

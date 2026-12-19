# Tab Indentation Color

Tabインデントを色やバーで可視化し、ネストの深さを一目で分かりやすくするObsidianプラグインです。

## 機能

- インデントレベルごとに異なる色を割り当てて表示
- 表示スタイルを2種類から選択可能
  - 背景色でインデント部分を塗りつぶす
  - 縦線（バー）でインデントの区切りを表示
- タブだけでなく、スペースインデントにも対応（何文字で1レベルとみなすか設定可能）
- 縦線スタイル時の線の太さを調整可能
- レベルごとの色を設定画面から自由にカスタマイズ可能

## インストール

### 手動インストール

1. このリポジトリをクローン、またはリリースからダウンロード
2. `npm install` で依存関係をインストール
3. `npm run build` でビルド
4. `main.js`、`manifest.json`、`styles.css`（あれば）を Obsidian vault の `.obsidian/plugins/obsidian-tab-indentation-color/` にコピー
5. Obsidian の設定 → コミュニティプラグイン からプラグインを有効化

## 開発

```bash
npm install
npm run dev    # 開発用ビルド（ウォッチモード）
npm run build  # 本番用ビルド
```

## ライセンス

MIT

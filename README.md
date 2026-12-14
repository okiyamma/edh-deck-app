# EDHデッキ

統率者戦（EDH）のデッキ構築・仮回し用の個人向けWebアプリです。データはブラウザ内（IndexedDB）に保存し、サーバーは持ちません。カード情報は [Scryfall API](https://scryfall.com/docs/api) から取得します。

## 現在できること（第1段階）

- デッキリストの読み込み（貼り付け／ファイル選択）
  - Magic Online の .txt 書き出し（空行の後の1〜2枚を統率者として扱う）
  - 晴れる屋のデッキリスト（「統率者」「デッキ」見出し、日本語名）
  - MTGA / Moxfield 形式（`Commander` `Deck` `Sideboard` 見出し、`(SET) 番号`、`#タグ`）
- 表示: パイル（画像を重ねて名前の帯だけ見せる）、文字パイル、カード、リスト
- グループ分け（カードタイプ／マナ総量／色）と並び順（マナ総量／名前）
- カード名の日本語・英語切り替え
- カードをクリック（タップ）で拡大、枚数・区分（統率者／メイン／サイド／検討中）の変更
- 読み込めなかった行の修正・追加

## 開発

```sh
npm install
npm run dev     # 開発サーバー
npm test        # 単体テスト
npm run build   # dist/ に出力
```

main ブランチへの push で GitHub Pages に自動公開されます（`.github/workflows/deploy.yml`）。

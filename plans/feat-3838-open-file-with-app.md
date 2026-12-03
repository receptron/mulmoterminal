# feat: open a file in an app from the file tree's right-click menu (#3838)

ファイルツリーで画像を右クリックして、写真レタッチ（`retouchPhoto`）をその画像で開く。拡張子とアプリの関連付けは、アプリ側が宣言する。MulmoTerminal 独自の拡張で、`gui-chat-protocol` の `ToolDefinition` にも MulmoClaude にも手を入れない。

## 宣言（`OPENS_FILES`）

ローカルプラグインの `definition.js` が `TOOL_DEFINITION` に並べて書き出す。

```ts
export const OPENS_FILES = {
  extensions: [".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif", ".bmp"],
  pathArgument: "imagePath",
  arguments: { adjustments: {} },
};
```

- `extensions`：小文字、`.` で始まる。比べるときはファイル名の側を小文字にする。
- `pathArgument`：絶対パスを入れる引数。`TOOL_DEFINITION.parameters.properties` にない名前なら使わない。
- `arguments`：パスのほかに毎回渡す引数。必須の引数を空で満たすため。`pathArgument` と同じ名前は持てない。

形と中身の判定は `common/opensFiles.ts` の純粋な関数。サーバーは読み込み時に確かめ、正しくない宣言は警告を出して捨てる（ツールそのものは今までどおり出す）。ブラウザは `/api/apps` の答えを同じ関数で読み直す。

## 流れ

1. `plugins-registry.ts` の `loadLocal` が `OPENS_FILES` を読み、`LoadedPlugin.opensFiles` に持つ。
2. ツールの要約（`toolSummaries`）に `opensFiles` を載せる。`/api/apps?sessionId=` はこの要約を返すので、横のセルが呼べるアプリだけが宣言ごと届く。
3. `FilesPane` は横のセル（`viewModeSession`）が変わるたびに `/api/apps` を読み、宣言のあるアプリを覚える。
4. `filesRowActions` は、ファイルの行で、Canvas を置けるセルがあり、このマシンのファイルのとき、拡張子の合うアプリごとに `open-with-app` を出す。ラベルは「<アプリ名> で開く」。
5. 選ぶと `/api/apps/call` に、そのセッション・アプリ・引数（`arguments` ＋ `pathArgument` に絶対パス）を送り、成功したら Canvas を開く。Apps 一覧（`AppLauncher.vue`）と同じ呼び出しなので、`src/utils/callApp.ts` に切り出して両方から使う。失敗はペインのエラー表示に出す。

メニューの項目は `id` で区別していたが、`open-with-app` はアプリの数だけ並ぶので、`filesRowActionKey` を `:key` と `data-testid` に使う。

## 範囲外

- `editVideo`：`clips` に動画の長さが要る。動画全体を開く既定値をアプリに足してから宣言する。
- Markdown・HTML・シェイプ・CSV の既存の直書きを宣言に移すこと。
- インストールしたプラグインの宣言、ユーザー設定による上書き。

## テスト

- `common/opensFiles` の判定：正しい宣言、形の崩れ、`pathArgument` が定義にない、`arguments` と重なる、拡張子の照合（大文字、拡張子なし、ドットで始まる名前）。
- `retouchPhoto` の宣言：宣言した拡張子がすべて `checkImagePath` を通り、宣言が `common/opensFiles` の判定を通る。
- `filesRowActions`：出る条件（ファイル、Canvas、このマシン）と出ない条件、絶対パスと引数、複数アプリ。
- `appEntriesFrom`：宣言を持つアプリ、壊れた宣言は捨てる。
- 実際のアプリで、右クリックから Canvas にレタッチのカードが出ること。

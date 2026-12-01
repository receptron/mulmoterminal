# feat: `plugin add` installs a local package file (#3721)

#3714 の B。MulmoTerminal の中で作ったプラグインを、ユーザーが台帳を手で書き換えずに入れられるようにする。
core は `@mulmoclaude/core@7.6.0` で `file:<絶対パス>.tgz` を受け付ける（receptron/mulmoclaude#3705）。

## 変更

- `bin/plugin-command.js` の `installSourceFor(target, cwd, kindOf)`（純粋）。`kindOf` は、そのパスにあるものの
  種類（file / directory / other / none）を答え、例外を投げない（実装は `bin/plugin.js` の `pathKind`）。
  - `github:` と npm の名前は、末尾が `.tgz` でも打たれたまま渡す（レビュー1周目：`github:o/repo.tgz` を
    ファイル扱いしていた）。
  - `file:<パス>`（大文字小文字を問わない）とパスらしいもの（`.`、`..`、`./`、`../`、`/`、`C:\` で始まる）は、
    コマンドを実行したフォルダーから見た絶対パスに直し、`file:<絶対パス>` にする。core は絶対パスしか受け付けないため。
  - `.tgz` で終わるだけの裸の名前は、そのファイルがここにあるときだけファイルとして扱う。npm は `foo.tgz` という
    名前を許すので、ファイルが無ければ npm の名前として渡す。
  - フォルダーは断り、`npm pack` してからそれを入れるよう案内する。core はフォルダーを固めない
    （固めるとパッケージ自身のスクリプトが動く）。
- `bin/plugin.js`：`plugin add` が `installSourceFor` を通してから core に渡す。断られたら終了コード 2。
- 設定画面（`server/routes/installedPluginRequests.ts`）：`file:` のソースは、Check でも Install でも
  400 で断る。大文字小文字と前後の空白は問わない。
  - ブラウザから、この機械の任意のパスを読ませないため。
  - core のエラーはパスと失敗の理由を返すので、ファイルがあるかどうかを探る手段にもなる。
- `@mulmoclaude/core` を `^7.6.0` に上げた。
- 使い方の表示、`mulmoterminal --help`、ガイド（en / ja）、README。

## 決めたこと（ユーザーの判断）

- 設定画面では `file:` を受け付けない。CLI とエージェントだけに許す。

## テスト

- `test/bin/plugin-command.spec.ts`：
  - npm と `github:` はそのまま渡す。
  - `.tgz`、`file:`、パスらしいものは絶対パスにする。
  - フォルダーは案内付きで断る。
- `test/bin/plugin.spec.ts`：
  - `./my-plugin-0.1.0.tgz` を、ネットワークに触れずに入れられる（台帳の `source` は `file:<絶対パス>`）。
  - フォルダーは終了コード 2 で断り、何も書かない。
- `test/server/infra/tools/installedPluginRows.spec.ts`：
  - `file:` を Check でも Install でも断る（大文字小文字と空白を問わない）。
  - `file` を含むだけの npm 名や `github:` は通す。
- 壊して確かめた。次の6通りは、どれもテストが赤になる。
  - フォルダーを受け付ける
  - 絶対パスに直さない
  - パスらしいものを見ない
  - 設定画面で `file:` を受け付ける
  - 大文字小文字を区別する
  - CLI が打たれたままを渡す

## 開発者向けのページ（ユーザーの依頼で同じ PR に足した）

`docs/guide/{en,ja}/plugin-development.md` を新しく作った。入れたプラグインが通る道筋の全体を、開発者向けに書いている。

- 3つの入れ元と、それぞれで検査すること
- 台帳の形
- 起動時の読み込み（展開、2つの形、ツール名の受け入れ規則、`plugins` グループ、事前の許可が無いこと）
- 呼び出しの経路と、答えの各項目の行き先
- View の読み込み（一覧、import map、shadow root、`useRuntime`）
- ファクトリが受け取る実行時の機能
- 今の開発の回し方、出てこないときの確かめ方、まだ無いもの

書いた事実は、該当するコードを読んで確かめた（`pluginRuntime.ts`、`runtimeToolAdmission.ts`、`servedToolGroup.ts`、
`runtime-plugin-routes.ts`、`src/runtimePluginLoader.ts`、`src/composables/pluginRuntime.ts`、`tool-envelope.ts`、core の
展開の印）。`installed-plugins.md` からリンクした。

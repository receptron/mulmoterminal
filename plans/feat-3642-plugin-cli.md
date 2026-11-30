# feat: `mulmoterminal plugin add / remove / list` (#3642, PR2)

## 目的

PR1 で、台帳 `<作業領域>/plugins/plugins.json` に書いたプラグインを起動時に読み込めるようになった。PR2 は、その台帳を
手で書かずにすむ CLI を足す。インストール処理そのものは `@mulmoclaude/core@7.5.0` の `installRuntimePlugin` /
`uninstallRuntimePlugin`（receptron/mulmoclaude#3692）を使い、MulmoTerminal 側は引数・確認・表示だけを持つ。

## 使い方

```
mulmoterminal plugin add <npm名[@版 | @dist-tag] | github:owner/repo[#tag]> [--yes] [--cwd <dir>]
mulmoterminal plugin remove <npm名> [--cwd <dir>]
mulmoterminal plugin list [--cwd <dir>]
```

## 決めたこと

- **インストール時にプラグインのコードは実行しない**（core と同じ。ユーザーの判断で確定）。親計画
  `feat-3642-runtime-plugins.md` の「ツール名を表示し、衝突したら断る」はやめる。ツール名はコードを走らせないと
  分からないため。確認では名前・版・出所（`npm:…` / `github:…#tag`）と、置き換える既存の版を出す。名前の衝突は
  これまでどおり起動時に断り、ログに残す。
- **作業領域はランチャーと同じ規則で決める**: `--cwd` > `CLAUDE_CWD` > 実行したディレクトリ
  （`bin/cli-args.js` の `chooseCwd`）。サーバはランチャーからこの値を `CLAUDE_CWD` として受け取るので、
  CLI が書く台帳とサーバが読む台帳が一致する。台帳の場所は毎回表示する。
- **確認は y/N**（`bin/prompt-yes-no.js`）。`--yes` で省略。端末でない（stdin が TTY でない）のに `--yes` が
  無ければ、何も書かずに断る。時間切れは「いいえ」と同じ扱い。
- **「いいえ」・時間切れ・確かめの失敗では、パッケージのファイルも台帳の項目も書かない。** core は確認の前に
  `plugins/` フォルダを作るので、空のフォルダが残ることはある。害が無いので core の順序は変えず、文書には
  そのとおりに書く（codex-cross-review 3 周目）。
- **再起動が要る**ことを、追加・削除の後に表示する。
- **GitHub のトークンは送らない**。公開リリースはトークン無しで取れる。環境変数のトークンを黙って外部に
  送るのは避け、必要になったら明示のオプションとして足す。
- 台帳の場所（`plugins/`, `plugins/plugins.json`, `plugins/.cache`）は `bin/` が TypeScript を読めないため
  `bin/plugin-paths.js` に置き、`server/infra/tools/runtime-plugins.ts` の `runtimePluginPaths` と一致することを
  spec で固定する。

## 純粋な部分（spec で両方向を試す）

- 引数の解析: サブコマンド、`--yes`、`--cwd`、`-h`、未知の引数、引数の過不足。
- 表示: 確認の文面（置き換えの有無）、結果（installed / cancelled / failed、removed / not-installed / failed）、
  一覧（空、`source` 無し）。

## 範囲外

- Settings の画面（PR3）、作者向けの雛形（PR4）。
- 動いているサーバへの即時反映（再起動が要るのは MulmoClaude と同じ）。

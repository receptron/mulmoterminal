# feat: plugin add に GitHub の URL を貼れるようにする

Issue: #3829

## 方針

- `@mulmoclaude/core` を `^7.9.0` に上げる（`yarn add`）。URL の解釈は core の `parseInstallSource` が行い（receptron/mulmoclaude#3770）、CLI（`bin/plugin.js`）も設定画面の経路もそれを通るので、このリポのコードは変えない
- 入れたプラグインのガイド（en / ja）の GitHub の段に、ブラウザのアドレス（リポジトリ = 最新のリリース、`releases/tag/<tag>` = そのタグ）を貼れること、台帳には `github:` の形で残ることを一段落足す
- 設定画面の入力欄の placeholder は変えない（`github:` の形のまま）

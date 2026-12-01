# docs: from the template to an installed plugin (#3642, PR4)

## 目的

プラグインの作者が「雛形から作る → 試す → 公開する → 入れてもらう」までを、ガイドだけで辿れるようにする。

## 分け方

PR4 は2つのリポジトリにまたがる。

- receptron/mulmoclaude#3698 — 雛形 `create-mulmoclaude-plugin` の変更。
  - タグを push すると `npm pack` の tgz をリリースに添付する GitHub Actions を加える。core の GitHub からの
    インストールは、リリースに `.tgz` がちょうど1つあることを求めるため。
  - サンプルのツールが `data` を返すようにする。2つのアプリはどちらも、`data` があるときだけ Canvas に描く。
  - 作成後の案内と、書き出す README を今の手順に直す。
- この PR — MulmoTerminal のガイド（`docs/guide/{en,ja}/installed-plugins.md`）。雛形の変更を前提に書くので、
  mulmoclaude 側がマージされてからマージする。

## 決めたこと（ユーザーの判断）

- 雛形の3点は1つの PR にまとめる。
- Actions はリリースに添付するだけで、npm には公開しない（作者のリポジトリにトークンを置かない）。
- `create-mulmoclaude-plugin` は今回 npm に公開しない。ガイドはチェックアウトから動かす手順のまま。

## ガイドの変更

- 「雛形から始める」: リリース用の設定が入ったこと、サンプルが `{ message, data }` を返して描かれること、
  公開前に MulmoTerminal で試す方法（`npm pack` して手作業で入れる）。
- 「公開する」: npm なら `--access public` で公開し（スコープ付きの名前は公開にしないと入れられない）、名前で入れる。GitHub ならリリースに `.tgz` がちょうど1つ要り、雛形ならタグの push で
  自動で添付される。
- #3678 で後回しにした文言を直す: 別のフォルダで起動したときの台帳は「空」ではなく、そのフォルダ自身の台帳で、
  MulmoClaude 用に入れたものが無い。

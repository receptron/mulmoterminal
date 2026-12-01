# feat: a bundled skill that builds a plugin with the user (#3714)

#3714 の最後の段階。手順1〜4（手元の .tgz を入れる、動いている間の読み直し、Claude Code への知らせ、開いているページの追従）
で、セルの中で「作る → 入れる → 試す」を回す道具が揃った。それを順に進める同梱スキルを足す。

## 決めたこと（ユーザーと）

- 名前：`mulmoterminal-plugin-create`。
- 作る場所：セルの今のディレクトリ（ユーザーが別の場所を言えばそこ）。

## スキルの流れ（`server/skills/mulmoterminal-plugin-create/SKILL.md`）

1. 1問ずつ聞く：いつ呼ばれるか、入力、答えとカード、保存とボタン、外部のサービスと鍵、名前と言語。
   ツール名が空いているかを `/api/tools` で確かめる（同じ名前は読み込みで黙って飛ばされるため）。仕様を1枚で見せて承認を待つ。
2. `npx create-mulmoclaude-plugin@latest <名前>` で雛形を作り、カウンターを仕様に置き換える。
3. `yarn typecheck && yarn lint && yarn build`。
4. `npm pack` して `mulmoterminal plugin add ./<tgz> --yes --cwd <ワークスペース>`。ワークスペースは
   `/api/plugins/runtime/ledger` の `ledgerPath` から求める。`--cwd` を省くと今のフォルダーの台帳を書いてしまうため、必ず渡す。
5. 試す：Claude Code は同じセッションで新しいツールを呼べる。ほかのエージェントは新しいセルで。ページは自分で読み込む。
6. 変更のたびに 3〜5。
7. 公開はユーザーが頼んだときだけ。`npm publish` はユーザーが実行する。

## ほかの変更

- `common/bundledSkills.ts` に足す。設定を書くスキルではないので、ルーター（`mulmoterminal-config`）の対象外に入れた
  （`install-bundled-skills.spec.ts`）。
- 設定 → 入れたプラグイン に **プラグインを作る** のボタン（`SkillLaunchButton`）。下の操作との違い（既にあるものを
  入れるだけ）をボタンの説明に書いた。5か国語。
- ガイド（en / ja）：「エージェントと一緒に作る」の節を足し、「まだ無いもの」から外した。CLAUDE.md の同梱スキル一覧。

## テスト

- `InstalledPluginsSection.spec.ts`：ボタンを押すと `launch-skill` で `mulmoterminal-plugin-create` を渡す。
- 同梱スキルの一覧とディスクの一致、frontmatter の形は既存の spec が見る。

## 確かめていないこと

- スキルを本物のエージェントで最後まで通すこと。このアカウントの Claude は利用上限で 12月5日まで動かせない。
- 試験用サーバーで、スキルの中のコマンドを順に実行して確かめた：`/api/tools` の名前の一覧（最初は項目名を `name` と
  書いていて何も出なかったのを、ここで見つけて `toolName` に直した）、`/api/plugins/runtime/ledger` からワークスペースを
  求める部分、`plugin add ./x.tgz --cwd <ワークスペース>` で入り、少し後に一覧へ出ること。スキルが `~/.claude/skills/` に写ること。
- 公開中の `mulmoterminal`（15.2.0）は `plugin add ./x.tgz` をまだ持たない。このスキルはそれを含む次の版と一緒に出るので、
  `npx mulmoterminal@latest` はその版以降になる。

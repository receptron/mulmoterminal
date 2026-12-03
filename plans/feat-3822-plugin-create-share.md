# skill(plugin-create): 作った Mulmo App を人に渡すところまで進める

Issue: #3822

## 方針

- `server/skills/mulmoterminal-plugin-create/SKILL.md` の手順 7 を「人に渡す」に書き直す。頼まれたときだけ、作成・公開の各手順の前に確認、は維持
- GitHub release を第一候補にする（npm アカウントも OTP も要らず、雛形が release ワークフローを持っている）
  - `gh auth status` → git 化（ファイルは名前で add、lockfile 必須）→ `gh repo create --source . --push` → `v<version>` のタグ → `gh run watch` → `.tgz` が1つか → 自分のワークスペースに `plugin add github:…` で入れ直して確認 → 送る文面
- npm は本人が publish（OTP は答えられない）。報告後に `npm view` と入れ直しで確認
- 2版目以降の手順
- description に「人に渡す（share / publish / release）」でも起動することを足す
- ガイド `plugin-development.md` の skill 節（en/ja）をこの流れに合わせる
- 受け取る人の入れ方は `github:owner/repo#tag`。GitHub の URL を貼れるようになる core の変更（receptron/mulmoclaude#3770）が出たら別 PR で書き足す

## 事実の出典

- 雛形の `.github/workflows/release.yml`（lockfile が無いと止まる、タグと版の一致、`.tgz` は1つ）: `npx create-mulmoclaude-plugin` の出力を読んだ
- MulmoClaude の `plugin add`: mulmoclaude 2.17.0（npm 公開済み）

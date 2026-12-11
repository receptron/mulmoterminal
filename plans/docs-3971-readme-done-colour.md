# docs(readme): 「完了・未確認」の状態色を緑に直す (#3971)

## 問題

README.md と README.ja.md の機能一覧が、done（完了・未確認）の色を青と書いている。#1307 でセルの done を `--done`（緑）に揃えたときに、この二行が残った。README のほかの箇所と実装（`src/components/cellStatusClasses.ts` の `border-done`、`src/style.css` の `--done`）は緑。

## 変更

- `README.md` の `**done, unreviewed** (blue)` → `(green)`
- `README.ja.md` の `**完了・未確認**（青）` → `（緑）`

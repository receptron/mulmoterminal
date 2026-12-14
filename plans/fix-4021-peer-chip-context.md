# fix: peer チップがコピーする文字列に「セッションの名前である」ことを添える (#4021)

## 問題

peer チップ（@）は `~/.claude/sessions/<pid>.json` の `name` をそのままコピーしていた（#3237）。
Claude Code はこの名前を `<フォルダ>-<16進2桁>` で作っていたが、今はチャットのタイトル
（`1234 draft tasks`、`Issue 1235`）を入れることがある。手元の `~/.claude/sessions/` でも両方の形式が
混ざっているのを確認した。タイトルは普通の文や作業項目の説明と見分けがつかず、貼り付けられた側の
チャットは SendMessage の宛先だと気づかない。

## 決めたこと（ユーザーと）

1. コピー形式は固定。設定で選べるようにはしない。
2. 文字列は英語で固定。読むのは相手のエージェントで、UI の言語とは関係がない。
3. 形式: `the Claude Code session named "<name>" (reach it with SendMessage)`。
   名前の引用は `JSON.stringify` で行い、名前に `"` が入っていても引用の範囲がずれないようにする。
4. タイトルが変わる・他のセッションと重なる問題は扱わない（別 issue にする）。

## 変更

- `src/utils/peerAddress.ts`: 名前 → コピーする文字列。純粋関数。
- `src/components/PeerNameChip.vue`: `copy()` がそれを書き込む。ツールチップと aria の名前表示はそのまま。
- `src/i18n/tips/*.ts`: ツールチップの「クリックでコピー」を、宛先と分かる形でコピーすると言う文言にする。
- `server/agents/claude/claude-peers.ts`: 名前の形式についての古いコメントを直す。
- `README.md`: `peer` チップの説明を合わせる。
- テスト: `test/src/utils/peerAddress.spec.ts` と `PeerNameChip.spec.ts`。

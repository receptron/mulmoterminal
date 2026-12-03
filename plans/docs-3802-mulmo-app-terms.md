# docs: README の GUI ツールの呼び名を Mulmo App に揃える

Issue: #3802

## 方針

- 利用者向けの説明文で、gui-chat-protocol のプラグインを「Mulmo App」と呼ぶ
  - 「Why you'll want it」の Canvas の項目
  - 依存表の ffmpeg の行、「Installing a plugin」と「Calling an app by name」の段落
  - Tech stack 表の行、Decks の節、GUI panel の段落
- GUI panel の段落のあとに、MulmoKit / Mulmo App / ホストの関係を短く書き、
  gui-chat-protocol の README の該当節へ案内する
- 翻訳版 README（ja / ko / zh / zh-TW）の Canvas の一行も揃える
- コマンド名・UI の表示名・API・識別子は変えない（`plugin add`、Settings → Installed plugins、`/api/plugins/*`、`PluginFrame`）
- Claude Code / Muse / Cursor のプラグイン、API 仕様、プロジェクト構成、`docs/guide/` は触らない

## 確認

- 変更前後でインラインコード・コードブロック・リンク先が増減していないこと（足した案内リンクを除く）
- 見出しを変えないので、目次とアンカーは影響を受けない

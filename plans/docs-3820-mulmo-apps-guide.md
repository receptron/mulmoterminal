# docs(guide): Mulmo App と MulmoKit を1ページで紹介する

Issue: #3820

## 方針

- `docs/guide/{en,ja}/mulmo-apps.md` を新設。拡張機能の下で、プラグインの2ページの直前（`nav_order: 7`。`installed-plugins` は 8、`plugin-development` は 9 へ）
- 内容: Mulmo App とは（ツール + View）、呼び名は今もプラグイン、MulmoKit の3部品、同梱の Mulmo App（`plugins/plugins.json` の `packages` と `local`）、できる3つのこと（使う・入れる・作って渡す）
- 細部は既存2ページに任せ、各節から案内する。重複させない
- 用語集に `#mulmo-app`、既存2ページの冒頭に新ページへの一行
- 配布の受け取り側は `github:owner/repo#tag` と書く。GitHub の URL をそのまま貼れるようになるのは `@mulmoclaude/core` の変更（receptron/mulmoclaude#3769）が出てから、別 PR で書き足す
- スクリーンショットは既存の `installed-plugin-canvas.png` を使う

## 事実の出典

- 同梱の一覧: `plugins/plugins.json`
- 「プラグインを作る」ボタンとスキル: `src/components/settings/InstalledPluginsSection.vue`、`server/skills/mulmoterminal-plugin-create/SKILL.md`
- 配布の手順: `docs/guide/{en,ja}/installed-plugins.md` の Publishing、`create-mulmoclaude-plugin` の README

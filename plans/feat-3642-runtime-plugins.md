# feat: ユーザーが作った gui-chat-protocol プラグインを npm / GitHub からインストールして使う (#3642)

## 目的

1リポ = 1プラグインの gui-chat-protocol プラグインを、ユーザーが npm か GitHub から入れ、MulmoTerminal を
ビルドし直さずに使えるようにする。台帳は MulmoClaude のランタイムプラグイン台帳
`~/mulmoclaude/plugins/plugins.json`（`CLAUDE_CWD` の下）を共有し、どちらのアプリで入れても両方で動く。

## 決定事項（issue の「決めること」を推奨案で確定）

1. **GitHub からはリリースに添付された tgz を取る。** `owner/repo` と任意のタグを受け取り、そのリリースの
   `*.tgz` を取得する。タグ省略時は最新リリース。`npm pack github:…` は使わない（`prepare` で作者の
   ビルドがユーザーの手元で走るため）。tgz が無いリリースは、理由を示して断る。
2. **台帳の読み書きと取得処理は共有パッケージに置く。** `@mulmoclaude/core` に新しいサブパス
   （仮名 `@mulmoclaude/core/runtime-plugins`）を作り、台帳の解析・追記・削除、npm / GitHub からの tgz 取得、
   展開、`package.json` からのエントリ解決をそこへ移す。MulmoClaude の `server/utils/files/plugins-io.ts` と
   `server/plugins/runtime-loader.ts` の該当部分もこれを使うように変える。台帳を書く実装を1つにして、
   2つのアプリでずれないようにするため。MulmoClaude 側の issue を別に立てる。
3. **ツールグループ `plugins` を新設する。**
   - ランタイムプラグインのツールはすべてこのグループに属する。プラグインが自分でグループを名乗る仕組みは
     作らない（作者がグループを選ぶと、確認なしで許可される `render` を名乗れてしまう）。
   - `AUTO_ALLOWED_TOOLS` には入れない。グループ単位で一括許可する経路（codex / Antigravity / grok）でも、
     確認が残る扱いにする（`external` と同じ）。
   - View を持つプラグインは Canvas に描くので、`CANVAS_TOOL_GROUPS` に `plugins` を加える。
   - `common/toolGroups.ts` の `GROUP_BY_TOOL` は静的なツールのものなので、そこへは足さない。
     サーバ側で「静的な対応 → 無ければ台帳から読み込んだツールなら `plugins`」と解決する関数を1つ作り、
     グループで判断している箇所（`mcp/tool-gate.ts`、`plugins-registry.ts` の `defs` の絞り込み、
     `TOOL_GROUPS` を回している各エージェントの配線）はそれを使う。
   - グループ id `mulmoterminal-plugins` は、ユーザーが自分の設定に書く公開の名前になる。後から変えると
     移行が要るので、この名前で確定とする。
4. **信頼: インストール時に出所を見せて確認を取り、出所を台帳に残す。**
   - CLI はパッケージ名・バージョン・出所（npm / GitHub のリポとタグ）を表示し、y/N で確認する
     （ツール名はコードを動かさないと分からないので出さない。PR2 で変更）
     （`bin/prompt-yes-no.js`）。`--yes` で省略できる。
   - 台帳のエントリに任意のフィールド `source` を足す（例: `npm:@scope/name@1.2.3`、
     `github:owner/repo#v1.2.3`）。MulmoClaude の `isLedgerEntry` は必須の4フィールドしか見ないので、
     足しても MulmoClaude の読み込みは壊れない。共有パッケージで正式なフィールドにする。
   - Settings の一覧に出所を表示する。
5. **名前の衝突**
   - インストール時: `TOOL_DEFINITION.name` が静的なツールか、台帳の既存プラグインと同じなら断る。
   - 読み込み時（台帳を手で書いた場合など）: MulmoClaude と同じく静的なツールが勝ち、先に読んだ方が勝つ。
     スキップしたものは理由つきでログに残す。
6. **リモートのセル（#3506）**: `onRemote` を持たないツールの既定の扱いにする。実際には、こちらのブラウザに同じプラグインが入っていればカードを名前で並べ、入っていなければ表示しない（`GuiPanel.vue` の `drawableCards` は、こちらに登録の無いツールのカードを落とす）。
7. **インストール後は再起動が要る**、を最初の版の仕様とする。MulmoClaude も同じで、ツール一覧
   （`toolDefinitions`）は起動時に1回作られる。CLI と Settings は再起動が要ることを表示する。

## 一区切りごとの PR

依存関係の順に並べる。それぞれ単独で戻せる。

### PR0（receptron/mulmoclaude）: 共有パッケージへの切り出し

- `@mulmoclaude/core/runtime-plugins`: 台帳の型と解析、追記、削除、tgz の展開、エントリ解決、
  インストール元の文字列の解析（`<npm名>[@<版>]` / `github:owner/repo[#tag]`）、tgz の取得。
- MulmoClaude をこれに乗せ換える。挙動を変えない切り出しなので `/refactor-safely` で新旧を並べて確認する。
- 公開してから PR1 で使う。

### PR1: 読み込みと描画（台帳を手で書けば動く状態）

- サーバ: `server/infra/tools/plugins-registry.ts` に4つ目の読み込み元として台帳を加える。展開済みの
  `dist/index.js` を import し、ファクトリ形は既存の `loadFactoryPackage`（`createPluginRuntime(name)`）、
  従来の形は `loadPackage` と同じ調整で `LoadedPlugin` に揃える。失敗したプラグインは飛ばして起動は続ける。
- グループ `plugins` と、その解決関数（決定事項 3）。
- API（MulmoClaude の `src/config/apiRoutes.ts` に揃える）:
  - `GET /api/plugins/runtime/list`
  - `POST /api/plugins/runtime/:pkg/dispatch`（View からの dispatch）
  - `GET /api/plugins/runtime/:pkg/:version/{*splat}`（配布物の配信。登録済みの `(pkg, version)` だけを解決し、
    realpath で閉じ込める。MulmoClaude の `pluginAssetScope` と、#3573 の確認と使用の間の差し替え対策に揃える）
  - OAuth の受け口は最初の版では作らない（使うプラグインが出てから）。
- 画面: `index.html` に importmap（`vue`、`gui-chat-protocol/vue`）、本番ビルドで importmap の行き先を
  ハッシュ付きの出力に書き換える Vite プラグイン（MulmoClaude の `runtimeImportmapBuildPlugin` に倣う）。
  `src/plugins-registry.ts` の `getPlugin` は、静的な登録 → ランタイムの登録の順に引く。CSS は
  `dist/style.css` を取得して、静的プラグインと同じく `PluginFrame` の Shadow DOM に入れる。
- 確認: `CLAUDE_CWD` を使い捨ての作業領域に向け、`@gui-chat-plugin/weather` を手で台帳に入れて起動し、
  ツールが `plugins` グループの MCP に出ること、呼ぶと Canvas に View が描かれること、
  画面のコンソールにエラーが無いことを見る（`verify-mulmoterminal` スキル）。

### PR2: CLI でのインストール

- `npx mulmoterminal plugin add <npm名[@版] | github:owner/repo[#tag]> [--yes]`、
  `plugin remove <npm名>`、`plugin list`。
- 取得した tgz を検証してから台帳に書く。検証に失敗したら台帳は書き換えない。
  - **計画から変更**（`plans/feat-3642-plugin-cli.md`）: インストール時にプラグインのコードは実行しないので、
    `TOOL_DEFINITION` の有無と名前の衝突は調べない（起動時に断ってログに残す、PR1 の動きのまま）。
    確認に出すのは名前・版・出所と、置き換える既存の版。検証は core の `installRuntimePlugin` が行う。
- 取得はタイムアウト付き（AbortController）。エラーには URL を含める。

### PR3: Settings の画面

- インストール済みの一覧（名前・版・ツール名・出所）、削除、npm 名 / GitHub リポからの追加。
- 再起動が要ることを表示する。
- 実装（`plans/feat-3642-plugin-settings.md`）: 追加は2段階（確かめる → 確認したバイトだけを入れる）。ツール名は
  起動時に読み込めたものだけに出る（コードを動かさずには分からないため、PR2 と同じ判断）。

### PR4: 作者向けの道具

- MulmoClaude の雛形 `create-mulmoclaude-plugin` を確認し、足りなければ、タグを打つと `npm pack` した tgz を
  リリースに添付する GitHub Actions を雛形に加える（receptron/mulmoclaude 側）。配布物から `vue` と
  `gui-chat-protocol` を外す約束は `docs/plugin-development.md` と receptron/mulmoclaude#3275 に従う。
- MulmoTerminal のガイド（`docs/guide/{en,ja}`）に「プラグインを作って公開し、入れる」までの手順を書く。
- 実装: receptron/mulmoclaude#3698（雛形）と `plans/feat-3642-plugin-author-guide.md`（ガイド）。雛形に足りなかった
  のは、リリースへの添付に加えて、サンプルが `data` を返さず描かれないことと、作成後の案内の古さだった。

## PR1 の実装で分かったこと（計画からの変更）

- **codex はグループ単位で全ツールを自動許可している**（`codexGuiMcpServers` の `autoApprove: true`、所有者の決定）。
  計画の「`external` と同じく確認が残る」は誤りだった。`plugins` グループだけ `autoApprove: false` にした。
  codex の単一ビュー（全ツールを1つの URL で渡す）はツール単位に絞れないので、そこではインストールした
  ツールも確認なしで動く。copilot・Antigravity・grok・muse も、全部を許可するモードで起動すれば同じ。
- claude のワークスペース（`allowedToolNames()` で全ツールを許可）からも、インストールしたツールは外した。
- MulmoClaude の `/api/plugins/runtime/:pkg/dispatch` は作らない。View の呼び出しは、すべてのツールと同じ
  `/api/plugin/<toolName>` に行くので、呼ぶものがない。
- グループの判定は `common/toolGroups.ts` の静的な表に加えて、起動時に台帳から読んだツールを `plugins` と
  答える `server/infra/tools/servedToolGroup.ts` を通す。画面側の Canvas の空の表示（ツール名の一覧）には
  インストールしたツールは出ない。
- テストが開発者自身の台帳を読まないよう、vitest の設定で `MULMOTERMINAL_SKIP_INSTALLED_PLUGINS=1` を立てる。
- core 7.4.0 の公開前は `yarn link` でつないで開発した。7.4.0 には MulmoClaude 側の他の変更も入っていて、
  `node:fs` を部分的に差し替えていたルートの spec 3 本が読み込み時に落ちたので、本物の `node:fs` を土台に
  広げる形に直した。

## テスト

どの判断も、ファイルシステムやネットワークを持たない純粋な関数に切り出し、正常系と異常系の両方を試す。

- インストール元の文字列の解析: npm 名（スコープ付き・版付き）、`github:owner/repo`、タグ付き、空、空白、
  `..` を含むもの、余計な区切り。
- 台帳の解析: 配列でない、必須フィールド欠け、型違い、`source` の有無、未知のフィールド。
- エントリ解決: `exports` の4つの形、`module` / `main` への後退、どれも無い場合。
- 衝突の判定: 静的なツールとの衝突、台帳内の衝突、衝突なし。
- グループの解決: 静的なツール、ランタイムのツール、どちらでもない名前（`constructor` などの組み込み名を含む）。
- 配信ルート: 登録済みでない `(pkg, version)`、エンコードした `../`、展開先から外へ出るリンク。
- MulmoClaude との互換: `source` を足したエントリを MulmoClaude の `isLedgerEntry` 相当が受け入れること。

## 確認が要る点

- `createPluginRuntime(name)` の `files.data` などの置き場所が、MulmoClaude と同じ
  `~/mulmoclaude/data/plugins/<pkg>` になっているか。共有の作業領域なので、ずれると同じプラグインが
  2つのアプリで別々のデータを持つ。
- MulmoClaude はランタイムプラグインを「ロール」で絞っている。MulmoTerminal にロールは無いので、
  グループ `plugins` のオン・オフがその代わりになる。この違いは意図的なものとしてコメントと PR に書く。
- 配信ルートは、ブラウザがモジュールの取得に認証を付けられないため認証なしになる（MulmoClaude と同じ）。
  MulmoTerminal のリモート接続（トークン）の経路でも同じ扱いでよいかを PR1 で確かめる。
- `server/mcp/broker.ts` は `toolDefinitions` を起動時の import で受け取る。台帳の読み込みが
  それより前に終わる順序になっているかを確かめる。

## 範囲外

- 再起動なしの反映（インストール直後にツール一覧を作り直す）
- マーケットプレイス（receptron/mulmoclaude#1160）
- プロジェクトのディレクトリごとのプラグインの有効・無効

---
title: プラグインの開発 — 入れたプラグインが動く仕組み
nav_title: プラグインの開発
layout: default
parent: 拡張機能
grand_parent: 日本語
nav_order: 9
description: プラグインを作る人向け。gui-chat-protocol のプラグインが MulmoTerminal の中を通る道筋の全体。パッケージ、3つの入れ方（npm、GitHub のリリース、手元の .tgz）、何が検査されるか、台帳、起動時の読み込み、ツールの呼び出しが処理に届くまでと結果が描かれるまで、渡される実行時の機能、開発の回し方、まだ無いもの。
---

# プラグインの開発

このページは**プラグインを作る人**向けです。MulmoTerminal がプラグインをどう入れ、読み込み、動かすかを
書いています。プラグインが出てこない、描かれないときに、どこで止まっているかを見分けるのに使ってください。
人のプラグインを入れるだけなら[プラグインを入れる](installed-plugins.html)を読んでください。パッケージに
必要なものの一覧も、そのページの[プラグインを書く](installed-plugins.html#write)にあります。プラグイン
（Mulmo App）とは何か、手早く作って人に渡す道筋は [Mulmo App と MulmoKit](mulmo-apps.html) にあります。

ここに書く仕組みは、すべて MulmoClaude と共通です。2つのアプリは同じ[ワークスペース](glossary.html#workspace)の
同じ台帳を、同じコード（`@mulmoclaude/core/runtime-plugins`）で読みます。なので、片方で動くプラグインは、
もう片方でも同じように読み込まれます。

## 全体の流れ {#overview}

1. **作る。** 2つの束を持つパッケージを作ります。サーバー側の入口と、ブラウザで描く View（`dist/vue.js`）です。
2. **固める。** `npm pack` で `.tgz` にします。
3. **公開する。** npm に公開するか、GitHub のリリースに添付するか、手元に置いておきます。
4. **入れる。** `mulmoterminal plugin add`（または設定画面）が `.tgz` を取ってきて（または読んで）検査します。
   確認の後、`<workspace>/plugins/` に写し、`<workspace>/plugins/plugins.json`（**台帳**）に項目を足します。
   この時点では、プラグインのコードは一切動きません。
5. **起動する。** MulmoTerminal の起動時に台帳を読み、各 `.tgz` を `plugins/.cache/<名前>/<版>/<中身のキー>/`（パッケージファイルの sha256）に展開して、
   サーバー側の入口を読み込みます。そのツールは、`plugins` グループを持つセルのツール一覧に加わります。
6. **呼ぶ。** エージェントがツールを呼ぶと、MulmoTerminal の MCP サーバーを通って
   `POST /api/plugin/<ツール名>` に届き、あなたの処理が動きます。
7. **描く。** 答えに `data` があれば、Canvas に送られます。ブラウザは `dist/vue.js` を読み込み、それで結果を描きます。

5 は、**MulmoTerminal が動いている間にも**起きます。変更から少しして `plugins/` を読み直し、それ以後に開くセルに
ツールを出します。すでに動いていた Claude Code には MCP で知らせ、ツール一覧を取り直させます。ほかのエージェント
（codex など）は起動し直すまで一覧がそのままです。開いているページは、新しい View や入れ直した View を自分で読み込み、外したものは消します。

## 入れ方：3つの入れ元 {#sources}

| 入れ元 | 書き方 | CLI | 設定画面 | 検査すること |
|---|---|---|---|---|
| npm | `@scope/name`、`name@1.2.3`、`name@beta` | ○ | ○ | tarball をレジストリの `dist.integrity`（sha512 / sha384 / sha256）と照らします。パッケージの名前と版は、指定したものと一致する必要があります。版の範囲指定は断ります。 |
| GitHub のリリース | `github:owner/repo`、`github:owner/repo#v1.0.0` | ○ | ○ | リリースに `.tgz` が**ちょうど1つ**必要です。GitHub が `sha256:` のダイジェストを記録していれば、中身と照らします。 |
| 手元のファイル | `./my-plugin-0.1.0.tgz`、`file:<パス>.tgz` | ○ | **×** | ファイルを一度開き、そこから読みます。ネットワークは使いません。通常のファイルでないものは断ります。 |

- **パスの扱い：** CLI は相対パスを絶対パスに直してから core に渡します。
- **フォルダーは断ります：** 固めるとパッケージ自身のスクリプトが動きますが、インストールではプラグインの
  コードを動かさないためです。先に自分で `npm pack` してください。
- **設定画面はパスを受け付けません：** 画面から、この機械の任意のパスを読ませないためです。

**非公開の GitHub リポジトリ**には、`GITHUB_TOKEN` にトークンが要ります。CLI はシェルから、設定画面は
MulmoTerminal の起動時に一度だけ読みます。無いと GitHub は、存在しないリポジトリと同じく 404 を返し、
MulmoTerminal はその旨を1行足します。トークンは GitHub の API にだけ送られ、どこにも書かれません。

どの入れ元も、その後は `@mulmoclaude/core` の同じ検査を通ります。

- **大きさ：** ダウンロード（またはファイル）は 50 MiB まで。展開後の大きさは 256 MiB までで、展開する前に、
  伸ばしながら測ります。
- **中身：** `plugins/` の横の一時フォルダーに展開します。パッケージの外を指すリンクを含むものは断ります。
- **`package.json`：** npm のパッケージ名、正確な版、パッケージの中に実在するサーバー側の入口
  （`exports["."]`、次に `module`、次に `main`）が必要です。
- **確認：** 入れる内容を表示します。名前、決まった版、入れ元、置き換える項目です。確認するまで何も書きません。
- **写し：** `.tgz` は、npm の名前に中身の短いハッシュを足した名前（`scope-name-1.2.3-0123456789ab.tgz`）で
  `plugins/` に写します。同じ名前で中身の違うファイルを上書きすることはありません。

## 台帳 {#ledger}

`<workspace>/plugins/plugins.json` は JSON の配列で、プラグインの名前ごとに1項目です。

```json
[
  {
    "name": "@you/my-plugin",
    "version": "0.1.0",
    "tgz": "you-my-plugin-0.1.0-0123456789ab.tgz",
    "installedAt": "2026-12-01T00:00:00.000Z",
    "source": "github:you/my-plugin#v0.1.0"
  }
]
```

- **`source`：** `npm:<名前>@<版>`、`github:<owner>/<repo>#<タグ>`、`file:<絶対パス>` のどれかです。ただの
  ラベルで、読み込みには `tgz` を使います。そのため `file:` の項目は、元のファイルを消しても動きます。
- **置き換え：** すでにある名前を入れると、その項目を置き換えます。同じ版で中身が違うときは別のフォルダーに
  展開されるので、動いている MulmoTerminal は次の読み直しで新しいコードを読み込みます。古いフォルダーは
  残します（動いているサーバーが使っているかもしれないものは消しません）。
- **外す：** `plugin remove` は項目だけを外します。`.tgz`、展開済みの写し、プラグインのデータは残ります。
- **読めない項目：** 起動時は飛ばし、台帳を書き直すときはそのまま残します。JSON の配列でない台帳は、
  上書きせずに断ります。

## 起動時の読み込み {#loading}

起動時に、MulmoTerminal は起動したワークスペース（`--cwd`、次に `CLAUDE_CWD`、次に今のフォルダー）の台帳を読みます。

1. **展開：** 各項目の `.tgz` を、パッケージファイルの sha256 をキーにした `plugins/.cache/<名前>/<版>/<中身のキー>/`
   に展開します。印のファイルで展開済みを記録するので、同じ中身を後で読むときは繰り返しません。そのフォルダーから
   読み込み済みのプラグインは、読み込み直さずに使い回します。ファイルの実体がそのフォルダーの外にある項目は飛ばします。
2. **読み込み：** サーバー側の入口を読み込みます。形は2つのどちらかです。
   - **ファクトリ**（`export default definePlugin((runtime) => ({ TOOL_DEFINITION, async <ツール名>(args) {…} }))`）。
     [実行時の機能](#runtime)を渡して、一度だけ呼びます。
   - **普通の export**（`TOOL_DEFINITION` と、ツール名と同じ名前の関数）。
3. **受け入れ：** MulmoTerminal が同梱するツールと同じ名前のツールは、公開しません。入れたプラグイン同士で
   名前がぶつかったら、台帳で先にある方が勝ちます。MulmoClaude と同じ規則です。
4. **グループ：** そのツールは **`plugins` グループ**に入ります。
   - どのセルで見えるかは、このグループで決まります（[どのセルで使えるか](installed-plugins.html#which-cells)）。
   - 入れたツールは、他の GUI ツールがすべて許可済みの場合でも、**事前に許可されることはありません**。
     エージェントは実行前に確認します。

サーバーのログには、各段階が `[plugins/runtime]` 付きで出ます。

- `extracted`
- `loaded { requested, succeeded }`
- ツールが名前を取れなかったときは `tool "<名前>" is not offered — …`

展開や読み込みに失敗した項目は、ログに出して飛ばします。台帳として読めない項目（項目の欠け、型の違い）は、
ログに出さずに飛ばします。どちらもサーバーの起動は止めません。

## ツールの呼び出し {#calling}

1. **エージェントが呼ぶ：** `TOOL_DEFINITION.parameters` に合う引数で、`mcp__…__<ツール名>` を呼びます。
   parameters は、そのまま MCP の入力スキーマとしてエージェントに渡しています。
2. **処理に届く：** MulmoTerminal の MCP サーバーが、その引数を `POST /api/plugin/<ツール名>` に送り、
   あなたの処理を呼びます。
3. **答えを返す：** 処理はオブジェクトを返します。MulmoTerminal が読むのは次の項目です。

   | 項目 | 行き先 |
   |---|---|
   | `message` | エージェントへ。ツールの結果の文として渡ります |
   | `instructions` | エージェントへ。`message` の後に、次にしてほしいことを伝えます |
   | `data` | **Canvas へ。** `data` があるときだけ描かれ、View には結果全体が `selectedResult` として渡ります |
   | `jsonData` | View が使う構造化データ。無ければ `data` を使います。エージェントには渡りません |
   | `title` | カードの見出し |

   `message` も `instructions` も無い答えは、エージェントには「Done」と伝わります。
4. **失敗したとき：** 例外を投げると、エージェントにはツールのエラーとして返ります。

## View {#view}

- **一覧の取得：** ブラウザは `GET /api/plugins/runtime/list` を聞きます。答えは
  `{ plugins: [{ name, version, toolName, description, assetBase }] }` です。
- **読み込み：**
  - プラグインごとに `<assetBase>/dist/vue.js` を読み込み、`<assetBase>/dist/style.css` を取ってきます。
  - このファイルの経路が返すのは、このサーバーが読み込んだプラグインの中のファイルだけです。
- **外から読み込めるもの：**
  - `vue` と `gui-chat-protocol/vue` は、import map を通してアプリ自身のものになります。
  - それ以外の依存は、すべて `dist/vue.js` に取り込んでください。
- **出すもの：** `dist/vue.js` は、`toolDefinition` と `viewComponent`（View）を持つ `plugin` という1つの
  オブジェクトを出します。`export const plugin = { … }` か、デフォルト export の `plugin` プロパティです。
  `toolDefinition` と `viewComponent` を別々に export しても読まれません。
- **描き方：**
  - View は **shadow root** の中に描かれるので、`style.css` はそのカードにだけ効きます。
  - View は結果を `selectedResult` という prop で受け取ります。あなたのデータは `selectedResult.data` から
    読んでください。
- **`useRuntime()`**（`gui-chat-protocol/vue`）で View が使えるもの：
  - `dispatch(args)`：同じ `POST /api/plugin/<ツール名>` を通して、**自分のツール**をもう一度呼び、処理の答えを
    返します。ボタンからの呼び出しとエージェントからの呼び出しは、引数の `kind` などで見分けてください。
  - `pubsub.subscribe(event, handler)`：サーバー側が publish したものを受け取ります。変更の後に、開いている
    すべてのタブを更新するのに使います。
  - `locale`：表示言語。プラグイン自身の翻訳表を引くのに使います。
  - `openUrl(url)`：リンクを開きます。許された種類の URL だけを開きます。

View が読み込めないときは、ブラウザのコンソールに `[plugins/runtime]` の行が出ます。その場合も、ツールは
エージェントからは動きます。

## ファクトリが受け取る実行時の機能 {#runtime}

どの機能も、そのパッケージ専用に区切られています。

| 機能 | 中身 |
|---|---|
| `files.data` | プラグイン専用の、消えないフォルダー `<workspace>/data/plugins/<encodeURIComponent(名前)>/`。MulmoClaude も同じフォルダーを使います |
| `files.config` | 設定用のフォルダー `<workspace>/config/plugins/<encodeURIComponent(名前)>/` |
| `files.artifacts` | 共有の、ユーザーが見られる成果物フォルダー（専用ではありません） |
| `fetch(url, { timeoutMs, allowedHosts })` | 既定で30秒の時間制限が付いた `fetch`。`allowedHosts` を渡すと、それ以外のホストは断ります |
| `fetchJson(url, { parse })` | 同じものを JSON で。`parse` で絞らない限り、結果は `unknown` のままです |
| `pubsub.publish(event, payload)` | `plugin:<名前>:<event>` でブラウザに送ります。View の `pubsub.subscribe(event)` が受け取ります |
| `log.debug / info / warn / error` | サーバーのログに `[plugin/<名前>]` 付きで出します |
| `locale` | サーバー起動時のロケール（`LC_ALL` / `LC_MESSAGES` / `LANG`、無ければ `en`） |

- **ファイルを読み書きする場所：** ファクトリそのものが動いている間は、ファイルを読み書きしないでください。
  ツールの処理の中だけにします。ファクトリはフォルダーの準備より前に呼ばれるためです。
- **書き込みを1つずつにする：** `gui-chat-protocol` の `createSerialLock()` を使うと、読んで直して書く処理を
  1つずつ動かせます。

## エージェントと一緒に作る {#skill}

同梱スキル `mulmoterminal-plugin-create` が、下の回し方をセルの中で全部進めます。**設定 → 入れたプラグイン**の
**プラグインを作る**を押すか、エージェントにプラグインを作りたいと頼んでください。ツールで何をしたいかを1問ずつ聞き、
仕様を見せて承認をもらい、セルの今のディレクトリに雛形から作り、ビルドし、このワークスペースに入れて一緒に試します。
変更のたびに同じことを繰り返します。

人に渡したいと頼むと、その先まで進めます。何かを作ったり公開したりする手順の前には、毎回確認を取ります。

- **GitHub の release で** — フォルダを lockfile ごと git のリポジトリにし（最初のコミットの前に入れるファイルを
  見せます）、GitHub にリポジトリを作り
  （`gh repo create`。公開か非公開かは選べます）、版のタグを push し、雛形の release ワークフローを待って、
  release に `.tgz` がちょうど1つ付いたかを確かめます。
- **npm で** — `npm publish --access public` はあなたが実行します（npm のログインとワンタイムコードを
  聞かれるため）。スキルはフォルダとコマンドを示し、終わったら `npm view` で確かめます。

どちらでも、公開したものを受け取る人と同じやり方（`plugin add github:…` か npm の名前）で自分のワークスペースに
入れ直し、公開したものから入ることを確かめてから、送る文面を出します。設定 → 入れたプラグイン に入れる文字列と、
MulmoTerminal・MulmoClaude の `plugin add` のコマンドです。次の版では、`version` を上げてタグを打ち直すか、
もう一度 publish してもらいます。

## 今の開発の回し方 {#loop}

1. **作り始める。**
   - 雛形から始めます（[雛形から始める](installed-plugins.html#write)）。
   - 2つの束、`data` を返すサンプル、翻訳、リリース用の設定が最初から入っています。
2. **ビルドして固める。**

   ```bash
   yarn build && npm pack
   ```

3. **プラグインのフォルダーから入れる。**

   ```bash
   npx mulmoterminal@latest plugin add ./my-plugin-0.1.0.tgz --yes --cwd <workspace>
   ```

   同じ版でも中身が新しければ置き換わるので、試すたびに版を上げる必要はありません。
4. **少し待って確かめる**（起動し直しは要りません。動いているサーバーが `plugins/` を読み直します）。
   - ログに `[plugins/runtime] reloaded` と `loaded` が出ます。
   - `/api/plugins/runtime/list` にツールが載ります。
   - **新しく開いた**セルでツールを呼ぶと、カードが描かれます（開いているページは新しい View を自分で読み込みます）。
5. **直して、2 から繰り返す。**

できあがったら、npm に公開するか（`npm publish --access public`）、タグを push して GitHub のリリースを
作ります。[公開する](installed-plugins.html#publish)を見てください。

### 出てこないとき

| 症状 | 見るところ |
|---|---|
| ツールがエージェントの一覧に無い | サーバーのログの `[plugins/runtime]` の行。サーバーを起動したワークスペースの台帳に項目があるか。ツール名がすでに使われていないか。そのセルに `plugins` グループがあるか |
| ツールは動くが何も描かれない | 答えに `data` があるか。ブラウザのコンソールに `[plugins/runtime]` の行が無いか |
| カードに違うものが描かれる | View が `selectedResult` そのものではなく、`selectedResult.data` を読んでいるか |
| 変更が反映されない | 変更の後に開いたセルを使っているか。ログに `[plugins/runtime] reloaded` が出ているか。ブラウザのコンソールに View が読み込めなかったと出ていないか |

## まだ無いもの {#not-yet}

- **Claude Code 以外のエージェントに変更を知らせること。** サーバーは MCP の変更の知らせ
  （`notifications/tools/list_changed`。Claude Code はこれを聞いています）を受けるエージェントには知らせますが、
  ほかのエージェントは起動し直すまでツール一覧を持ち続けます。
- **1つの名前に1つの版だけ。** 入れると、その名前の他の版は置き換わります。

## 関連

- [プラグインを入れる](installed-plugins.html)：入れ方、外し方、データ、読み込まれないとき
- MulmoClaude 側の説明：[docs/plugin-runtime.md](https://github.com/receptron/mulmoclaude/blob/main/docs/plugin-runtime.md)
- 雛形ツール：[`npx create-mulmoclaude-plugin`](https://www.npmjs.com/package/create-mulmoclaude-plugin)（[ソース](https://github.com/receptron/mulmoclaude/tree/main/packages/create-mulmoclaude-plugin)）

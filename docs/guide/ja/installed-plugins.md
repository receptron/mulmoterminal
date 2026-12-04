---
title: プラグインを入れる — npm や GitHub から自分の GUI ツールを足す
nav_title: プラグインを入れる
layout: default
parent: 拡張機能
grand_parent: 日本語
nav_order: 8
description: gui-chat-protocol のプラグイン（1リポジトリ = 1プラグイン）をワークスペースに入れると、エージェントがそのツールを呼べるようになり、結果が Canvas に描かれます。MulmoClaude と共有です。`mulmoterminal plugin add` での入れ方（手作業でも入れられます）、どのセルで使えて誰が実行前に確認するか、データの置き場所、外し方、読み込まれないときの確かめ方、プラグインに必要なもの。
---

# プラグインを入れる

**入れたプラグイン**は、自分で MulmoTerminal に足すツールです。
[gui-chat-protocol](https://www.npmjs.com/package/gui-chat-protocol) のプラグインで、npm のパッケージ
1つ（または GitHub のリポジトリ1つ）として配られます。中身は、エージェントが呼べる**ツール**と、その結果を
セルの横の [Canvas](glossary.html#gui-panel) に描く **View** です。入れたプラグインは
[Mulmo App](mulmo-apps.html) のことです。何なのか、どう作るのかは先にそちらを読んでください。

![入れたプラグインの View が Canvas に出ているところ：ワークスペースのセルから呼んだ @gui-chat-plugin/weather の天気予報](../images/installed-plugin-canvas.png)

入れたプラグインは、**ワークスペースのプラグイン台帳**に載ります。MulmoClaude が読むのと同じ台帳です。
どちらかのアプリに入れたプラグインはもう一方でも読み込まれ、保存したデータも両方で1つを使います。

> **設定 → モデルとサーバ → 入れたプラグイン**から入れるか、コマンドラインの `mulmoterminal plugin add` で入れます。
> どちらも同じ台帳に同じことをします。

## 始める前に：どのフォルダがワークスペースか {#workspace}

以下はすべて**[ワークスペース](glossary.html#workspace)**の中での作業です。MulmoTerminal が起動時に
`Workspace: …` と表示するフォルダで、次の順に決まります。

1. `--cwd` で渡したフォルダ
2. 環境変数 `CLAUDE_CWD`
3. どちらも無ければ、**`npx mulmoterminal` を実行したフォルダ**

**MulmoClaude とプラグインを共有するには、2つのアプリが同じワークスペースを使う必要があります。**
変えていなければ `~/mulmoclaude` です。ふだん別のフォルダから起動しているなら、
`npx mulmoterminal --cwd ~/mulmoclaude` で起動してください。別のフォルダで起動すると、そのフォルダ自身の
台帳を読むので、MulmoClaude 用に入れたプラグインはそこにはありません。

台帳とパッケージのファイルは、ワークスペースの `plugins` フォルダにあります。

```text
<workspace>/plugins/
  plugins.json                         ← 台帳：入れたプラグインごとに1件
  gui-chat-plugin-weather-2.1.0-0123456789ab.tgz  ← パッケージのファイル
  .cache/<name>/<version>/<key>/       ← 各パッケージを展開する場所（自動で作られます）
```

## プラグインを入れる {#install}

### 1. 入れる

**設定画面から。** **設定 → モデルとサーバ → 入れたプラグイン**を開き、**プラグインを足す**にパッケージ名
（または `github:owner/repo#タグ`）を入れて **確かめる** を押します。MulmoTerminal がダウンロードして確かめ
（この時点ではまだ何も入れません）、名前・版・出所と、置き換える版を表示します。**入れる** を押すと、表示した
ものがそのまま入ります。間でパッケージが変わっていたり、入っているものが（別のウィンドウやコマンドラインから）
変わっていたりしたら断られ、もう一度確かめるよう求められます。ワークスペースは
このサーバーが動いているもので、台帳の場所が表示されます。

**コマンドラインから** — 同じことを端末で行います。

npm からは、パッケージ名で入れます。版や dist-tag も付けられます。

```bash
npx mulmoterminal@latest plugin add @gui-chat-plugin/weather
npx mulmoterminal@latest plugin add @gui-chat-plugin/weather@2.1.0
```

GitHub のリポジトリからは、その**リリース**から入れます。最新のリリースか、`#` の後に書いたタグのものです。

```bash
npx mulmoterminal@latest plugin add github:owner/repo
npx mulmoterminal@latest plugin add github:owner/repo#v1.0.0
```

ブラウザに出ているアドレスをそのまま貼ってもかまいません。`https://github.com/owner/repo` なら最新のリリース、
`https://github.com/owner/repo/releases/tag/v1.0.0` ならそのタグのものです。台帳には `github:` の形で記録されます。

リリースには `.tgz` のファイルがちょうど1つ添付されている必要があります（[公開する](#publish)を参照）。
リポジトリを手元でビルドすることはしません。

**例: GitHub から PDF ビューアを入れる。** [gui-chat-plugin-pdf](https://github.com/michiof/gui-chat-plugin-pdf)
は、PDF を Canvas にカードとして表示する `presentPdf` ツールを追加します。npm には公開されていないので、
リリースから入れます。

```bash
npx mulmoterminal@latest plugin add github:michiof/gui-chat-plugin-pdf#v0.1.0
```

あとはエージェントにパスを伝えて「~/Downloads/report.pdf を見せて」と頼みます。

手元の**パッケージファイル**（`npm pack` が作る `.tgz`）からは、コマンドを実行するフォルダーから見たパスで入れます。

```bash
npx mulmoterminal@latest plugin add ./my-plugin-0.1.0.tgz
```

ファイルは同じように検査され、`plugins/` に写されるので、入れた後に消してもかまいません。プラグインの
**フォルダー**は断ります。先にそのフォルダーで `npm pack` を実行してください。固めるときにはパッケージ自身の
スクリプトが動きますが、インストールではプラグインのコードを動かさないためです。設定画面はファイルのパスを
受け付けないので、コマンドを使ってください。

**非公開のリポジトリ**から入れるには、そのリポジトリを読める GitHub のトークンを、環境変数 `GITHUB_TOKEN` に
入れておく必要があります。無いと GitHub は、存在しないリポジトリと同じく 404 を返し、MulmoTerminal はその旨を
表示します。コマンドは、実行したシェルの環境変数を読みます。

```bash
GITHUB_TOKEN=$(gh auth token) npx mulmoterminal@latest plugin add github:owner/private-repo#v1.0.0
```

**設定画面**は、MulmoTerminal の起動時に一度だけ読むので、`GITHUB_TOKEN` を入れた状態で MulmoTerminal を
起動してください。トークンは GitHub の API にだけ送られ、台帳にもログにも書かれません。あると、GitHub が
1時間に受け付ける要求の数も増えます。

MulmoTerminal を起動するときと同じワークスペースで実行してください。`--cwd` を付けて起動しているなら、
こちらにも `--cwd <フォルダ>` を付けます。最初の行に書き換える台帳の場所が出るので、そこで確かめられます。

パッケージをダウンロードして確かめ、何を入れるかを表示してから尋ねます。

```text
Ledger: /Users/you/mulmoclaude/plugins/plugins.json
About to install @gui-chat-plugin/weather@2.1.0
  from npm:@gui-chat-plugin/weather@2.1.0
  Its code is not run now; MulmoTerminal runs it when it loads the plugin, a moment after this if it is running.
Install it? [y/N]
```

`y` と答えます。`--yes` を付けると尋ねません（尋ねる端末が無いときは `--yes` が必要です）。

パッケージのファイルや台帳の項目を書き込む前に確かめること（「いいえ」と答えたときや確かめに失敗したときは、
どちらも書き込みません。空の `plugins/` フォルダが残ることはあります）:

- **npm から** — ファイルのハッシュが、その版についてレジストリが公開したものと一致すること。
- **GitHub から** — ファイルのハッシュが、GitHub がそのリリースのファイルについて記録したものと一致すること
  （記録があるとき）。
- **どちらでも** — パッケージの名前と厳密な版があること、サーバー側の入口がパッケージの中のファイルであること、
  外を指すリンクが中に無いこと、大きさの上限。MulmoTerminal にすでにあるツールと同じ名前のツールを持つ
  プラグインは、ここでは見つけられません。名前を知るにはプラグインのコードを動かす必要があるためです。
  そういうプラグインは MulmoTerminal の起動時に飛ばされ、その旨が出力に出ます（[読み込まれないとき](#troubleshooting)）。

### 2. MulmoTerminal が読み込むのを待つ

動いている MulmoTerminal は、変更から少しして `plugins/` を読み直し、ログに `[plugins/runtime] reloaded` を出します。
変更とは、コマンドや設定画面での追加・削除、`plugins.json` の手での編集、同じワークスペースを使う MulmoClaude
からの変更です。それ以後に開くセルでツールが使え、設定画面と `/api/plugins/runtime/list` にも出ます。すでに
動いていた **Claude Code** には MCP で知らせ、ツール一覧を取り直させます。開いているページも、新しい View や
入れ直した View を自分で読み込みます。まだ追従しないものが1つあります。ほかの**すでに動いていた**エージェント
（codex など）は、起動時のツール一覧のままです（新しいセルを開くか、そのエージェントを起動し直してください）。動いていない MulmoTerminal は、起動したときに読み込みます。

### 3. 読み込まれたか確かめる

起動時の出力に、展開したプラグインと、読み込めた数が出ます。

```text
[plugins/runtime] extracted { name: '@gui-chat-plugin/weather', version: '2.1.0' }
[plugins/runtime] loaded { requested: 1, succeeded: 1 }
```

`succeeded` が `requested` より少なければ、どれかが読み込まれていません。[読み込まれないとき](#troubleshooting)を
見てください。ただし `succeeded` はツール名を比べる前に数えます。MulmoTerminal（か台帳で先のプラグイン）がすでに
使っている名前のツールを持つプラグインは、読み込めた数に入ったうえで、`tool "…" is not offered` の行を出して
外されます。確かなのは `http://localhost:34567/api/plugins/runtime/list`（ポートを変えていればその番号）を開くことです。
ツールが実際に出ているプラグインだけと、それぞれが出しているツールが並びます。

### 手作業で入れる {#by-hand}

コマンドがしていることはこれだけなので、自分でもできます。自分でビルドしたパッケージのファイルを入れるときなどに使います。

#### 1. パッケージのファイルを手に入れる

プラグインは**パッケージのファイル**（`.tgz`）から入れます。npm 自身がダウンロードするのと同じファイルです。

- **npm から** — どのフォルダでもよいので、`npm pack <パッケージ名>` でダウンロードします。

  ```bash
  npm pack @gui-chat-plugin/weather
  # → gui-chat-plugin-weather-2.1.0.tgz
  ```

- **GitHub のリポジトリから** — その **Releases** に添付された `.tgz` をダウンロードします。配っている
  リポジトリは `npm pack` で作っています（下の[公開する](#publish)を参照）。リリースにファイルが無い
  リポジトリは、先にビルドが要ります。クローンしてビルドし、その中で `npm pack` を実行してください。

#### 2. plugins フォルダに置く

`.tgz` を `<workspace>/plugins/` に移します（フォルダが無ければ作ります）。

#### 3. 台帳に書き足す

`<workspace>/plugins/plugins.json` を開き（無ければ `[]` と書いて作ります）、1件書き足します。

```json
[
  {
    "name": "@gui-chat-plugin/weather",
    "version": "2.1.0",
    "tgz": "gui-chat-plugin-weather-2.1.0.tgz",
    "installedAt": "2026-11-30T00:00:00.000Z"
  }
]
```

| 項目 | 中身 |
|---|---|
| `name` | パッケージの名前。`package.json` にあるとおり、`@scope/` があればそれも含めます |
| `version` | パッケージの版 |
| `tgz` | `plugins/` に置いたファイルの名前。パスではなく名前だけ |
| `installedAt` | 入れた日時（ISO 形式）。日付は何でも構いません |

4つとも必須です。1つでも欠けた項目は無視されます。ファイル全体が JSON の配列でなければ、全部が無視されます。

動いている MulmoTerminal は、保存から少しして変更を読み込みます（[上](#install)と同じです）。

## どのセルで使えるか {#which-cells}

入れたプラグインのツールは、専用のツールグループ **`plugins`** に入ります。`render`・`data`・`media`・`external` と
並ぶグループです。どのセルで使えるかは、ほかのグループと同じ決まりです
（[どのディレクトリで起動するか](basics.html#launch-dir)）。

| セル | 入れたツールが使えるか |
|---|---|
| **ワークスペース**の Claude・Codex・Copilot | 使えます。何も入れる必要はありません |
| **プロジェクトのフォルダ**の Claude・Codex・Copilot | 起動フォームでそのフォルダの **Installed plugins (plugins MCPs)** をオンにしたとき |
| Antigravity・Grok・Muse・Cursor（**どこでも**） | そのフォルダの **Installed plugins (plugins MCPs)** をオンにしたとき（[理由](basics.html#antigravity-gui-tools)） |
| シェル、起動コマンド | 使えません |

**Installed plugins (plugins MCPs)** のスイッチは、起動フォームでほかのツールグループのスイッチと並んでいます。
オンにすると、そのフォルダに MCP サーバー `mulmoterminal-plugins` を登録します（ほかのスイッチと同じ仕組みです）。
何も入れていなくても表示され、その場合は何も足しません。

**グループの無いセルでも、名前を挙げたアプリは使えます。** エージェントにアプリの名前で頼んでください
（「~/Desktop/a.jpg を retouchPhoto で補正して」）。エージェントは `mulmoterminal app <ツール名> '<引数の JSON>'` を実行でき、
結果はそのセルの Canvas に届きます（セルの **Canvas** ボタンで開きます）。入れたプラグインに限らず、ツールグループに入っている
すべてのアプリで使えます。名前の一覧は `mulmoterminal app list` で、ひとつのアプリが受け取る引数は
`mulmoterminal app describe <ツール名>` で出ます。手順は同梱のスキル `mulmoterminal-app` がエージェントに教えます。
このスキルは、あなたが名前を挙げたアプリにだけ使います。

**自分で開くこともできます。** Canvas の見出しに **アプリ** ボタンがあります。同じアプリが並ぶので、ひとつ選び、
その引数から作られたフォームを埋めて（ファイルのパスを取る欄には **選ぶ…** ボタンがあります）、**Canvas で開く** を押します。
カードはそのセルの Canvas に出て、エージェントには頼みません。オブジェクトや配列を取る欄は JSON で書きます。
中に必須の項目が無いオブジェクトの欄は空のままで構いません。別のマシンで動いているセルでは、このボタンは出ません。コマンドパレットの **Canvas のアプリ**（`apps-open` アクション。`keymap` でキーを割り当てられます）でも、今のターミナルに同じ一覧を開けます。公開したりアカウントで操作したりするツール
（`manageSharedApp`、`useSharedApp`、`manageShapeScript`）は、毎回の許可の確認を残すため、この方法では呼べません。
起動のときに一部のグループに絞られたセルでは、ほかのものは今までどおり断られます。
シェルのセルでは `--session <id>` を付けてください。

## 使う {#use}

プラグインでできることをエージェントに頼むと（「東京の天気は？」など）、エージェントがツールを呼びます。
結果に見せるものがあれば、上の画像のように、プラグインの View が Canvas に描きます。Canvas に出る
「頼めるツール」の一覧にも、入れたツールがそのグループの下に並びます。

### 実行前に確認が出るか {#approval}

入れたプラグインは他人が書いたコードなので、**MulmoTerminal はそのツールを「確認なしで動かすツール」の一覧に
入れません**。そのうえで確認が出るかどうかは、エージェントと、MulmoTerminal がそれを起動するモードで決まります。
そして多くのエージェントは、何についても確認しないモードで起動されます。

| エージェント | 入れたツールの実行前に確認が出るか |
|---|---|
| プロジェクトのフォルダの Codex | **出ます** — `plugins` サーバーは、Codex に「承認する」と伝えていない唯一のグループです |
| ワークスペースの Codex | 出ません — ワークスペースの Codex のセルは全ツールを1つのサーバーで受け取り、まとめて承認されています |
| Claude | Claude Code が判断します。セルは `auto` の許可モード（`CLAUDE_PERMISSION_MODE`）で動き、呼び出しごとに Claude Code 自身が決めます。必ず確認させたいなら `CLAUDE_PERMISSION_MODE=default` にします |
| Copilot | 出ません — `--allow-all-tools` で起動しています |
| Antigravity・Grok | 出ません — それぞれの「すべて承認」の指定で起動しています |
| Muse | 出ません — `--yolo` で起動しています |
| Cursor | 出ません — `--force` で起動しています |

つまり、プラグインを入れることは、エージェントにそれを動かさせることだと考えてください。
**信頼できるプラグインだけを入れてください。** ツールは MulmoTerminal のサーバーの中で、サーバーが届く範囲すべてに
届く状態で動きます。View も MulmoTerminal と同じページの中で動きます。

## データの置き場所 {#data}

何かを保存するプラグインには、専用のフォルダが2つ用意されます。名前はパッケージ名を `encodeURIComponent` で
変換したもので、MulmoClaude と同じです。そのため、2つのアプリが同じデータを見ます。

```text
<workspace>/data/plugins/%40gui-chat-plugin%2Fweather/
<workspace>/config/plugins/%40gui-chat-plugin%2Fweather/
```

以前の MulmoTerminal は、これを `_gui-chat-plugin_weather` という名前にしていました。古い名前のフォルダは、
プラグインが最初に使うときに新しい名前へ移されます。**両方**の名前があるときは新しい方（MulmoClaude の方）を使い、
古い方はそのまま残して、両方の場所を書いた警告を出力に出します。混ぜることも、消すこともしません。

## 更新する・外す {#update-remove}

- **入っているものを見る** — **設定 → 入れたプラグイン**に、それぞれが出しているツールか、*まだ読み込まれていません*
  （動いている MulmoTerminal は変更から少しして読み込みます。このままなら[読み込まれないとき](#troubleshooting)を見てください）が並びます。端末からは `npx mulmoterminal@latest plugin list`。
- **更新** — 新しい版を `plugin add` します（名前だけなら最新の版）。入っている版と置き換わり、どの版を
  置き換えたかが出ます。動いている MulmoTerminal は少しして読み込みます。古い版のファイルは `plugins/` と `.cache/` に使われないまま残るので、
  消して構いません。
- **外す** — 設定画面のその行の削除ボタンか、`npx mulmoterminal@latest plugin remove <名前>` で外します。動いている MulmoTerminal はそのツールを取り下げます。`plugins.json` からその項目を
  消します（手作業なら項目を消します）。`.tgz`、`.cache/` の中のフォルダ、データのフォルダは、消すまで残ります。
  データのフォルダを消すと、プラグインが保存したものが MulmoClaude でも消えます。

## 読み込まれないとき {#troubleshooting}

プラグインを読み込まなかったときは、その理由が起動時に `[plugins/runtime]` で始まる行で出力されます
（エラーの内容はその後ろに続きます）。MulmoTerminal 自体は必ず起動します。読み込みで出る行は次のとおりです。

| 出力の行 | すること |
|---|---|
| `tgz missing — skipping` | `tgz` の名前が `plugins/` の中のファイルと合っていません |
| `ledger entry tgz escapes plugins root — skipping` | `tgz` はファイル名にします。`../x.tgz` のようなパスは使えません |
| `ledger entry escapes plugin cache root — skipping` | `name` か `version` に `..` が入っています |
| `extract failed` | パッケージを展開できませんでした。ファイルが壊れていないか（ダウンロードし直す）、ワークスペースに書き込めるか、ディスクに空きがあるかを確かめてください |
| `package.json read/parse failed` / `package.json is not an object — skipping` | 読める `package.json` がありません。ビルドされた npm のパッケージではありません |
| `no entry specifier in package.json — skipping` | `package.json` がサーバー側の入口（`exports`・`module`・`main`）を指していません |
| `no TOOL_DEFINITION export — skipping` / `plugin module namespace is not an object — skipping` / `import failed` | gui-chat-protocol のプラグインではないか、サーバー側の束が同梱していないファイルを必要としています |
| `no execute handler matching TOOL_DEFINITION.name — dispatch will fail` | 読み込みは止まりません。ツールは一覧に出ますが、`TOOL_DEFINITION.name` と同じ名前の関数が無いので、呼ぶと失敗します |
| `tool "…" is not offered — MulmoTerminal ships a tool with that name` | 組み込みのツールと同じ名前を使っています。名前は組み込みの方のものです |
| `tool "…" is not offered — a plugin earlier in the ledger already offers it` | 2つのプラグインが同じツール名を出しています。台帳で先にある方が使われます |
| `ledger unreadable` | `plugins.json` を読めないか、JSON として解釈できません。起動時は入れたプラグインを1つも読み込みません。動いている間は、読めるようになるまで、それまで出していたプラグインを出し続けます（JSON としては正しくても配列でなければ、起動時には何も出力されずに空の台帳として扱われます。`plugin list` と `plugin add` は読めない台帳として断り、上書きしません） |

ツールは動くのに **Canvas に何も描かれない**とき:

- ブラウザのコンソールに `[plugins/runtime] <name>: …/dist/vue.js exports no plugin.viewComponent — its results are
  not drawn` と出ていれば、そのパッケージにはこのアプリ向けの View がありません。
- `[plugins/runtime] <name>: View did not load` と出ていれば、`dist/vue.js` が無いか、読み込みに失敗しています
  （エラーの内容がその後ろに続きます）。
- そうでなければ、ツールの結果に描くもの（`data`、下を参照）がありません。これはプラグイン側の作りです。

[別のマシンのホスト](remote.html)のセルでは、**そのホストに**入れたプラグインの結果は描かれません。このページが読み込むのは、
接続しているマシンに入れたプラグインの View だけだからです。同じプラグインがこちらにも入っていればカードは名前だけ並び、
入っていなければ表示されません。

## プラグインを書く {#write}

プラグインは npm のパッケージです。MulmoTerminal（と MulmoClaude）がそこに求めるものは次のとおりです。
どう入れられ、読み込まれ、呼ばれ、描かれるかの順を追った説明は、[プラグインの開発](plugin-development.html)にあります。

エージェントと一緒に作るなら、設定 → 入れたプラグイン の一覧の上にある **プラグインを作る** を押してください
（[エージェントと一緒に作る](plugin-development.html#skill)）。

### パッケージに入っていなければならないもの

| ファイル | 中身 |
|---|---|
| サーバー側の入口 | **サーバー側**。ES モジュールで、ツールの定義と、呼ばれたときに動くコードです。`package.json` が指します。`exports`（その `"."` の `import` か `default`）、無ければ `module`、それも無ければ `main` の順で、慣例では `dist/index.js` です。**import するものはすべてこの中に束ねてください。** `node_modules` の無い、展開しただけのフォルダから読み込まれるためです。Node の組み込みモジュールは構いません |
| `dist/vue.js` | ブラウザで動く **View** の ES モジュールで、パスはこのとおりでなければなりません。外から import してよいのは `vue` と `gui-chat-protocol/vue` だけで、この2つにはアプリ自身のものが渡されます。それ以外はすべて束ねてください。無くても構いません。その場合ツールはエージェントからは使えますが、Canvas には何も描かれません |
| `dist/style.css` | View のスタイルで、パスはこのとおりです。カードの中だけに効くので、ページのほかの部分は変えられません。無くても構いません |
| `package.json` | `name`、`version`、そして上のサーバー側の入口 |

### サーバー側

サーバー側の入口は、ツールの定義とそのコードを、次のどちらかの形で export します。

- **ファクトリ**（推奨） — `gui-chat-protocol` の `definePlugin` を使い、
  `export default definePlugin((runtime) => ({ TOOL_DEFINITION, async <ツール名>(args) { … } }))` と書きます。
  `runtime` からは、プラグイン専用のフォルダ（`files.data`・`files.config`、[上](#data)を参照）、タイムアウト付きの
  `fetch`、ログ、言語の設定が使えます。
- **そのままの export** — `export const TOOL_DEFINITION = { … }` と `export async function <ツール名>(context, args) { … }`。

関数の名前は `TOOL_DEFINITION.name` と同じにします。決まりが2つあります。

- **描かせたいなら `data` を返す。** Canvas は、結果に `data` があるときだけ描きます。エージェントに伝わるのは
  `message` と、次に何かさせたいときの `instructions` で、`jsonData` は渡りません。`message` も `instructions` も
  無い結果は、エージェントには「Done」として返ります。
- **ファクトリの実行中にファイルを読み書きしない。** 読み書きはツールの関数の中だけで行ってください。ファクトリは
  フォルダの準備ができる前に呼ばれるため、そこでのファイル操作は失敗します（MulmoClaude の MCP のプロセスでは
  例外になります）。

### View

`dist/vue.js` は、`toolDefinition` と `viewComponent` を持つ `plugin` という1つのオブジェクトを、
`export const plugin = { … }` で（またはデフォルト export の `plugin` として）出します。View には描く結果が `selectedResult` として渡されます。`gui-chat-protocol/vue` の
`useRuntime().dispatch(...)` で、自分のツールをもう一度呼べます。

### 雛形から始める

MulmoClaude のリポジトリには、この形の動くプラグインを書き出す雛形ツール `create-mulmoclaude-plugin` が
あります。中身はカウンターで、ファクトリ、View、翻訳、2つの束、リリース用の設定が入っています。
プラグインのフォルダーを作りたい場所で、`npx` で実行します。

```bash
npx create-mulmoclaude-plugin @you/my-plugin
cd my-plugin && yarn install && yarn build
```

各ファイルの説明は、書き出された `README.md` にあります。サンプルのツールは `{ message, data }` を返します。
`message` はエージェントに伝える文、`data` はカードに描くものなので、呼ぶと Canvas にカウンターが描かれます。

公開する前に MulmoTerminal で試すには、プラグインのフォルダで `npm pack` を実行し、できた `.tgz` を
`npx mulmoterminal@latest plugin add ./my-plugin-0.1.0.tgz` で入れます（[上](#install)）。動いている
MulmoTerminal は少しして読み込みます。（MulmoClaude なら
`mulmoclaude --dev-plugin <フォルダ>` で `dist/` から直接読み込めます。）

### 公開する {#publish}

npm、GitHub のリリース、またはその両方で公開します。1つのリポジトリに1つのプラグインです。

- **npm** — `npm publish --access public` で公開します（`@you/my-plugin` のようなスコープ付きの名前は、
  公開にしないとほかの人が入れられません）。使う人は名前で入れます：
  `npx mulmoterminal@latest plugin add @you/my-plugin`。
- **GitHub のリリース** — 使う人は `github:you/my-plugin#v0.1.0` で入れます。そのリリースには `.tgz` が
  **ちょうど1つ**添付されている必要があります。中身は `npm pack` の出力で、使う人はビルド済みのパッケージを
  受け取り、自分では何もビルドしません。雛形から作ったプラグインなら、その GitHub リポジトリから
  自動で行われます。`package.json` の `version` を上げ、ロックファイル（`yarn.lock` または
  `package-lock.json`）と一緒にコミットして、同じ版のタグを push します。

  ```bash
  git tag v0.1.0
  git push origin v0.1.0
  ```

  すると雛形の `.github/workflows/release.yml` がプラグインをビルドし、`npm pack` を実行して、できた
  ファイルをタグのリリースに添付します（リリースが無ければ作ります）。ロックファイルが
  コミットされていないとき、タグが `package.json` の版と違うとき、リリースに別の `.tgz` がすでにあるときは
  止まります。雛形を使わない場合は、自分で `npm pack` を実行してリリースに添付してください。

## 関連

- [プラグインの開発 — 入れたプラグインが動く仕組み](plugin-development.html)
- [どのディレクトリで起動するか — ワークスペースかプロジェクトか](basics.html#launch-dir)
- [Antigravity・Grok・Muse・Cursor はどこでも登録が要る](basics.html#antigravity-gui-tools)
- [ワークスペース](glossary.html#workspace)
- MulmoClaude 側の台帳の説明：[docs/plugin-runtime.md](https://github.com/receptron/mulmoclaude/blob/main/docs/plugin-runtime.md)

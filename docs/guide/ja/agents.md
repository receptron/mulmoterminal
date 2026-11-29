---
title: どのコーディングエージェントを使うか
layout: default
parent: ターミナル周り
grand_parent: 日本語
nav_order: 1
description: MulmoTerminal のセルで動かせるコーディングエージェントの一覧 — Claude Code / Codex / Antigravity / Grok / Muse / GitHub Copilot CLI / Cursor CLI。それぞれ何をインストールする必要があるか、会話をどう再開するか、GUI ツールをどう受け取るか、そして Claude Code を別のバックエンドや自分のコマンドラインで動かす方法。
---

# どのコーディングエージェントを使うか

1つのセルで動くエージェントは**1つ**で、空のセル上部の **Agent Picker** で選びます。選べる
エージェントは7つあり、ほかに **Shell** があります（Shell はエージェントではありません）。

エージェント同士は**置き換えがききません。** 各エージェントは会話を自分の場所に保存するので、
**会話を続けられるのは、その会話を書いたエージェントだけ**です。ピッカーを切り替えると
「or resume here」に出る一覧も変わります。また GUI ツールの受け取り方が3通りに分かれていて、
選ぶ前に読んでおく価値があるのはここです。

---

## 7つのエージェント {#at-a-glance}

| | Agent Picker | コマンド | バッジ | GUI ツールの受け取り方 | モデル指定 |
|---|---|---|---|---|---|
| **Claude Code** | Claude *(既定)* | `claude` | — | セッションに渡される | Model picker、または `providers` |
| **Codex** | Codex | `codex` | `cx` | セッションに渡される | `CODEX_MODEL` |
| **Antigravity** | Antigravity | `agy` | `agy` | ディレクトリのファイル | `ANTIGRAVITY_MODEL` |
| **Grok** | Grok | `grok` | `gk` | ディレクトリのファイル | `GROK_MODEL` |
| **Muse** | Muse | `muse` | `mu` | プラグイン（マシン単位） | `MUSE_MODEL` |
| **GitHub Copilot CLI** | Copilot | `copilot` | `cp` | セッションに渡される | `COPILOT_MODEL` |
| **Cursor CLI** | Cursor | `cursor-agent` | `cu` | ディレクトリのファイル（Cursor のセルがそこで起動するときに書き込みます） | `CURSOR_MODEL` |

どのコマンドも `CLAUDE_BIN` / `CODEX_BIN` / `ANTIGRAVITY_BIN` / `GROK_BIN` / `MUSE_BIN` /
`COPILOT_BIN` / `CURSOR_BIN` で差し替えられます（バージョン固定、ラッパー、`PATH` の外にある
パスなど）。

**それぞれが何を知らせるか。** 知らせ方は3つあり、エージェントごとに違います。音（と注目マーク）は
見ていないセルで出ます。通知はスマホに届きます（[スマホ通知](notifications.html)）。

| | セルの状態の点 | ターンが終わったときの音と通知 | 承認プロンプトで止まったときの音と通知 |
|---|---|---|---|
| **Claude Code** | 作業中と待ち | あり | あり |
| **Codex** | 作業中と待ち | あり | フックを許可すればあり（下記。Windows を除く） |
| **Antigravity** | 作業中と待ち（Windows を除く） | あり（Windows を除く） | なし |
| **Cursor CLI** | 作業中と待ち | あり | なし |
| **GitHub Copilot CLI** | 作業中だけ | あり | なし |
| **Grok**・**Muse** | なし | なし | なし |

Antigravity と Cursor の「待ち」は、ターンが終わったという意味です。どちらも、承認プロンプトで
止まったことを MulmoTerminal に伝えられません。そのため Copilot と同じく、承認プロンプトは音もなく
セルに出たままになります。Antigravity は、MulmoTerminal がディレクトリの `.agents/hooks.json` に
足すフックで知らせます。Grok・Muse のセルは正常に動き、静かなだけです。

**Codex では一度だけ答えが要ります。** 最初に開いた Codex セルのターミナルに **Hooks need review**
が出ます。**Trust all and continue** を選んで MulmoTerminal のフックを許可してください。Codex は
この答えを覚えるので、次のセルからは聞かれません。許可しなくても、ターンの終わりは知らせますが、
承認プロンプトは知らせません。

**使わないエージェントは入れる必要がありません。** コマンドが無いエージェントは、新規セルの Agent
Picker で**薄く表示されます**。選ぶと、起動できない理由と公式のインストール方法へのリンクが出て、開始ボタンは
押せないままです。他のエージェントには影響しません。この確認は MulmoTerminal の起動時に1回だけ行うので、
**インストールしたら MulmoTerminal を再起動してください**。既定のエージェントが無くて `npx mulmoterminal`
が起動を止めるときも、同じインストール方法を案内します。

---

## GUI ツールの受け取り方（ここが本当の違い） {#gui-tools}

「GUI ツール」は MulmoTerminal 自身の MCP ツールで、Canvas にチャートを描いたりワークスペースの
データを読んだりするものです。`render` / `data` / `media` / `external` の4グループに分かれます。

受け取り方は **3通り**あり、どれになるかはエージェントの CLI で決まります。設定で変えることは
できません。

### 1. セッションに渡される — Claude Code / Codex / Copilot

**ワークスペース**では、この3つはセッションの起動時に**全ツール**を受け取ります。登録も切り替えも
不要なので、ランチャーのフォームにはツールグループのトグルが出ません。

**プロジェクトディレクトリ**では、ランチャーの MCP トグルでそのディレクトリに対してオンにした
グループだけを受け取ります。

### 2. ディレクトリのファイル — Antigravity / Grok / Cursor

この3つは、起動時にツールを渡すことができません。どれも**ディレクトリの設定ファイル**を読み、
そこに登録されているものだけを使います。ワークスペースでも同じです。MulmoTerminal はこの
ファイルを、ディレクトリのトグルに合わせて書き換えます。

- **Antigravity**: MulmoTerminal が JSON ファイルを書き、トグルを切り替えるたびに書き直します。
  自分で足したサーバーはそのまま残り、ファイルは `git status` に出ません。
- **Grok** は `.grok/config.toml` を読みます。これはあなたのファイルなので、MulmoTerminal は直接
  編集せず `grok mcp add` を実行します。
- **Cursor** は `.cursor/mcp.json` を読みます。MulmoTerminal がこれを書くのは、トグルを切り替えた
  ときではなく、**そのディレクトリで Cursor のセルを起動したとき**です。また Cursor は、承認して
  いないサーバーを何も言わずに無視します。そこで MulmoTerminal は、セルの起動時に自分の書いた
  項目を承認します（`cursor-agent mcp enable`）。自分で書いた項目はそのまま残り、ファイルを
  `git status` から隠すのは MulmoTerminal が新しく作った場合だけです。

トグルの変更が届くのは、そこで**次に起動する**セッションからです。動いているセッションには
届きません。Antigravity・Grok・Cursor のどれかを選んでいるときは、ワークスペースでも4つの
トグルが出たままです。この3つが GUI ツールを得る方法は、ディレクトリのファイルしかないためです。

### 3. プラグイン（マシン単位）— Muse {#muse-plugin}

Muse には、起動時にツールを渡す方法も、ディレクトリごとの設定ファイルもありません。MCP サーバーは
**インストールしたプラグイン**から来ます。Muse のプラグインは、1つのディレクトリではなく
**マシン全体**に入ります。

そこで MulmoTerminal は**4グループ全部を持つプラグインを1つ**入れ、各セッションには、その
ディレクトリでオンにしたグループだけを使わせます。オンにしていないグループは、エラーではなく
**ツールが空**の状態で見えます。

知っておくとよい点が2つあります。

- **プラグインはマシン全体に入ります。** MulmoTerminal が起動したのではない Muse セッションでも
  `muse plugins list` に出ますが、そこからはツールを使えません。消すには
  `muse plugins remove mulmoterminal` を実行します。次の Muse セルがまた入れます。
- **Muse のプラグイン機能は、Muse 自身の実験的な機能です。** 将来の Muse で名前が変わったり
  無くなったりしても、Muse セルは起動します。GUI ツールが無くなり、警告が1行出るだけです。

---

## 会話の再開 {#resume}

**OR RESUME HERE** には、そのディレクトリの会話のうち **Agent Picker で選んでいるエージェントのもの**
だけが並びます。保存場所がエージェントごとに別なので、混ざることはありません。

| | 会話の置き場所 |
|---|---|
| Claude Code | 自身の会話記録のディレクトリ |
| Codex | セッションごとに書く記録ファイル（rollout） |
| Antigravity | 自身の会話ストア |
| Grok | ディレクトリをキーにした自身のストア |
| Muse | SQLite のセッションインデックス＋セッションログ |
| GitHub Copilot CLI | `~/.copilot/session-state/<id>/` と、マシン単位の SQLite インデックス |
| Cursor CLI | `~/.cursor/projects/<slug>/agent-transcripts/<id>/` |

**再開した Muse セッションでも GUI ツールは使えます。** 元と同じディレクトリで再開するので、
そのディレクトリでオンにしたツールが、会話と一緒に戻ります。

**再開した Muse セッションには、最初のプロンプトを渡せません。** MulmoTerminal がプロンプトを
入れた状態でセッションを始めるとき（コレクションのアクションやバックグラウンドのチャット）、Muse が
それを受け付けるのは新規セッションだけで、再開では受け付けません。

---

## ヘッダーのバッジ

Claude 以外のセルには短いバッジ（`cx` / `agy` / `gk` / `mu` / `cp` / `cu`）が付き、何が動いているか一目で分かり
ます。その横にモデル名とコンテキスト使用率、上下の矢印はそのセッションのトークン使用量です。

Muse のコンテキスト表示は「**直近の完了した呼び出し**の値」なので、コンパクションの後は
また下がります。

---

## Shell はエージェントではありません

**Shell** は OS 標準シェル（`$SHELL`）を起動します。インストールも設定も不要で、会話も GUI ツールも
ありません。

ピッカーの下にある**起動コマンド**も同じ考え方で、**書いたコマンドラインをそのまま**実行します。
MulmoTerminal はその中身を読みません。だから中身が `claude` の起動コマンドは、
**Claude Code が入った端末**であって**エージェントセッションではありません** — セッション ID も
再開もバッジも GUI ツールもありません。エージェントを起動するのは Agent Picker です。

---

## Claude Code を別のやり方で動かす {#claude-variants}

「Claude」の意味を広げるものが2つあり、どちらも **Claude 専用**です。

### 別のバックエンド / モデル — `providers`

`~/.mulmoterminal/config.json` の `providers` エントリで、**Anthropic 互換**のバックエンド
（OpenRouter、Moonshot、ローカルの Ollama ブリッジ、社内ゲートウェイなど）を登録できます。登録すると
Model picker に Anthropic のモデルと並んで出ます。ディレクトリごとに `provider` / `model` を固定
すれば、そのプロジェクトは常に同じもので動きます。

設定方法、組み込みモデル一覧の実測通過率、セッションの中からは診断しにくい設定ミスについては
[プロバイダーとモデル](providers.html)。

### 自分のコマンドライン — `customAgents`

`customAgents` エントリは、**あなた自身の** Claude Code の起動方法です（ラッパースクリプト、
バージョン固定したバイナリ、`ollama launch claude --model … --` など）。登録すると上記7つと並んで
Agent Picker に出ます。Claude Code の argv がまるごと後ろに付くので、セッションは再開でき、コストも
報告され、GUI ツールも得られます。設定ファイルに書くほか、**設定 → モデルとバックエンド** でも追加でき、そこで足すとすぐ Agent Picker に出ます。

起動コマンドとの違いはここです。エントリが `agent: "claude"` を宣言しているので、MulmoTerminal は
**どの CLI の引数を付ければよいかが分かります**。**対応しているのは Claude だけ**で、他のエージェント
名を書いても動くラベルにはなりません。

エントリの書式は[設定](config.html#custom-agents)を参照。

---

## Claude Code なしで起動する {#default-agent}

`npx mulmoterminal` は `claude` が見つからないと起動を拒否します。これは意図的な設計です —
ほとんどの環境が Claude Code を使っており、黙って別のエージェントで起動すると「今どれが
応答しているのか」が分からなくなるためです。しかし Codex や Copilot だけで作業していて
Claude Code を入れていない場合は、そのことを伝える必要があります。

**既定エージェントを宣言すると、チェックはその宣言に従います。** 次のどちらでも構いません:

```bash
npx mulmoterminal --agent codex
```

`~/.mulmoterminal/config.json`:

```json
{ "defaultAgent": "codex" }
```

**設定 → モデルとバックエンド → 既定のエージェント** で選んでも同じキーが書かれます。この環境で起動できない
エージェントは表示されますが選べません。保存すると次の起動が止まってしまうためです。

フラグが設定ファイルより優先され、フラグは書き戻されません — 1 回の起動についての指定だからです。
指定できるのは 7 つのエージェント id です: `claude`, `codex`, `antigravity`, `grok`, `muse`,
`copilot`, `cursor`。

宣言すると、変わるのはちょうど 2 つです:

1. **起動時のチェック対象が Claude Code から、そのエージェントに変わります。** 必須である点は
   同じです — 自分で指定した以上、それが無いマシンでは頼んだことができないので、空のグリッドを
   見せるより理由を伝えます。見つからない場合は、探したコマンド名と、上書き用の `<AGENT>_BIN`
   を示します。
2. **新しいセルがそのエージェントで開きます。** Agent Picker の初期値が Claude ではなくなります。

### 変わらないこと {#default-agent-not}

**すでに保存したセルは、保存したときのエージェントのままです。** グリッドのセルは Claude 以外の
ときだけエージェントを記録するので、Claude のセルは「そのフィールドが無い」状態で保存されます。
これは `defaultAgent` を後からどう変えても永続的に「Claude」を意味します。この設定を変えても
既存のセルが別のエージェントに付け替えられることはありませんし、Agent Picker を一度でも操作した
ブラウザは、その記憶した選択を保ちます。

「*既定*エージェント」という名前なのはそのためです — 新しく作るものの初期値を決めるだけです。

### `CLAUDE_BIN` は尊重されます {#claude-bin}

Claude Code を `PATH` の外に置いている場合は、`CLAUDE_BIN` にフルパスを設定すれば、起動時の
チェックがそこで見つけます。どのエージェントにも同じ上書きがあります — `CODEX_BIN`, `GROK_BIN`,
`CURSOR_BIN` など。

---

## リンク

- [基本編 — 画面の読み方](basics.html) — ランチャーのフォームを1つずつ
- [プロバイダーとモデル](providers.html) — Claude セッションのバックエンド
- [設定](config.html) — 全設定。`customAgents` もここ
- [Canvas と GUI パネル](features.html) — GUI ツールグループが実際に何をするか

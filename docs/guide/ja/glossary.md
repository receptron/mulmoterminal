---
title: 用語集 — 並列エージェント・worktree・バイブコーディング
nav_title: 用語集
layout: default
parent: 基本機能
grand_parent: 日本語
nav_order: 8
description: バイブコーディング（vibe coding）、並列エージェント、AI コーディングエージェント、git worktree、コックピットなど、MulmoTerminal のドキュメントに出てくる言葉を、実際の画面と結びつけて説明します。
---

# 用語集 — このドキュメントに出てくる言葉
{: .no_toc }

MulmoTerminal は、**Claude Code / Codex** のような **AI コーディングエージェント**（AI coding agent）を
**ブラウザのターミナル**から複数同時に動かすための道具です。このページは、ガイドに出てくる言葉を
「実際の画面のどこの話か」と一緒に並べたものです。

- TOC
{:toc}

---

## バイブコーディング（vibe coding）

作りたいものを言葉で伝えて、AI が書いたコードを受け取り、会話で直していく作り方。2025 年に
Andrej Karpathy が名付け、2026 年には手法として定着しました（Collins の Word of the Year）。

MulmoTerminal はこのやり方を**ターミナルで**やるための画面です。エディタに張り付くのではなく、
**エージェントに頼んで、結果を見て、次を頼む**というループが主役になります。1 体だけなら
`claude` をそのまま端末で叩けば足りますが、**同時に何体も回し始めると**「どれが今こちらを
待っているのか」が分からなくなる——そこがこのアプリの出発点です。

→ [基本編](basics.html)

## AI コーディングエージェント / CLI エージェント

コマンドラインで動き、コードを読み、ファイルを書き、テストを走らせ、PR まで出す AI です。
**Claude Code**（Anthropic）が標準で、**Codex CLI**（OpenAI）・Antigravity・Grok・Muse・GitHub Copilot CLI・
Cursor CLI もセル単位で起動できます。同じタスクを 2 つに投げて見比べる、片方にレビューさせる、
といった使い分けができます。

→ [複数のエージェントを混在させる](basics.html#claude-and-codex) ・ [セル同士を会話させる](conversation.html)

## 並列エージェント / マルチエージェント（parallel agents）

複数のエージェントを同時に走らせること。1 体が考えている間に別の作業を進められる代わりに、
**人間の注意**が足りなくなります。MulmoTerminal のグリッドは、この注意の配分を色と音で解く画面です。

- **入力・許可待ち**は琥珀色、**ターン完了**は緑のリング
- 呼ばれたセルだけ拾えばよく、全部を見張らなくてよい
- 通知音とスマホの Web Push で、画面を見ていなくても気づける

→ [基本編](basics.html) ・ [スマホ通知](notifications.html)

## グリッド / セル

**グリッド**は複数のエージェントを並べる画面（起動時に開くのはこちら）。**セル**はその 1 マスで、
中身はエージェントのセッション、あるいはシェルや 1 コマンド実行です。1 ページ 9 セルまで、
あふれるとページ（タブ）が増えます。

→ [基本編](basics.html)

## Agent Picker（エージェント選択）

空きセルのランチャフォーム上部にある **Claude / Codex / Antigravity / Grok / Muse / Copilot / Cursor / Shell** のトグル。その
セルを何として起動するかを決めます。**エージェントセッション**（再開できるトランスクリプト、
コスト・コンテキスト表示、「入力待ち」状態）を開始するのはこれ。ユーザーが書いたコマンドを
そのまま実行する**起動コマンド**（ランチャのチップ）とは別物です。

→ [基本編](basics.html)

## コックピット・ロスター

セルを拡大したときに横に出る、**全セッションの 1 行サマリー一覧**。ディレクトリ・AI 要約・
直近のプロンプト・最新の返答・状態語・PR フェーズが 1 行ずつ並びます。1 体に寄りながら、
残り全員の現在地を文字で追うための画面です。

→ [基本編](basics.html) ・ [行数の調整](config.html#cockpit-lines)

## GUI パネル（Canvas） {#gui-panel}

**拡大したセル**の横（タイルのメニューから開いたときはグリッドの右）に開くペイン。そのエージェントのツール呼び出しが、文字出力ではなく
図・フォーム・画像・書類・HTML・スライドとして描画されます。

## Mulmo App・MulmoKit {#mulmo-app}

**Mulmo App** は、エージェントがツールとして呼び、Canvas にカードで答えるアプリです。グラフ、フォーム、書類、写真の編集画面などがそうです。コマンド・設定・コードでは今も**プラグイン**と呼びます（`mulmoterminal plugin add`、設定 → 入れたプラグイン）。**MulmoKit** はそれを作るための道具一式（`gui-chat-protocol`、雛形の `create-mulmoclaude-plugin`、`@mulmoclaude/core`）で、MulmoTerminal も MulmoClaude もこれで作られているので、1つの Mulmo App が両方で動きます。

→ [Mulmo App と MulmoKit](mulmo-apps.html)

## ワークスペース（workspace） {#workspace}

サーバの**既定の作業ディレクトリ**（`CLAUDE_CWD`）。
決まり方は `--cwd` > 環境変数 `CLAUDE_CWD` > `npx mulmoterminal` を実行したディレクトリ の順です（`npx` を通さずにサーバを直接動かしたときは `~/mulmoclaude`）。
起動時に `Workspace: …` と表示されるのがその答えです。
Collections・Wiki・Accounting が読み書きするのはここで、MulmoClaude と併用するなら**両者で同じディレクトリ**（既定 `~/mulmoclaude`）にします。
MulmoClaude を clone したディレクトリのことではありません。

プロジェクトのディレクトリとは扱いが違い、**ここで起動した Claude / Codex / Copilot のセッションは、何も登録しなくても GUI ツールを全部持ちます**。Antigravity・Grok・Muse・Cursor は対象外（ワークスペースでも、それぞれそのディレクトリに登録されたものだけ → [Antigravity・Grok・Muse・Cursor はどこでも登録が要る](basics.html#antigravity-gui-tools)）。Shell や**起動コマンド**にはそもそも GUI ツールが付きません — コマンドラインが `claude` であっても同じです。起動コマンドは書いたとおりに実行されるだけで、エージェントのセッションにはなりません。

→ [どのディレクトリで起動するか](basics.html#launch-dir)

## git worktree

同じリポジトリの別ブランチを、別ディレクトリとして同時にチェックアウトする git の機能。
**複数のエージェントを同じリポジトリで走らせても衝突しない**ので、並列作業の前提になります。
MulmoTerminal はセルのランチャから worktree を作って、そこでセッションを起動できます。

→ [worktree で作業を隔離する](worktree.html)

## セッション永続化（tmux）

各セッションを tmux の中で動かすことで、**ブラウザをリロードしてもサーバを再起動しても**
そのまま再接続できる仕組み。tmux が無ければ通常の PTY で動き、その場合は再起動で失われます。

## RemoteHost（スマホから使う）

タスク完了・入力待ちを**スマホに Web Push** で飛ばし、スマホから**閲覧・返信・新規ターミナル起動**
までできる連携。席を立っている間に「呼ばれた」ことに気づけます。

→ [スマホ通知](notifications.html) ・ [スマホから使う](phone.html)

## Run セル / スクリプト

`script.json` に書いたコマンド（`yarn dev`・`yarn test` など）を走らせる**使い捨てのセル**。
失敗したら **出力を要約（AI）** で、エラー・原因・直し方を短くまとめさせられます。

→ [設定](config.html#よく使うコマンドを-run-メニューにscriptjson)

## プロバイダ（provider）

Claude Code が接続する Anthropic 互換のバックエンド。OpenRouter などを登録すると、
**Claude 以外のモデル**でセッションを動かせます。

→ [OpenRouter で別のモデルを使う](providers.html)

---

次へ：[設定方法](config.html)

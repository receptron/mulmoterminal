---
title: Mulmo App と MulmoKit — Canvas に出るアプリと、自分で作って配る方法
nav_title: Mulmo App と MulmoKit
layout: default
parent: 拡張機能
grand_parent: 日本語
nav_order: 7
description: Mulmo App とは何か（エージェントがツールとして呼び、答えを Canvas に画面で返すアプリ）、MulmoKit とは何か（それを作るための道具一式）、MulmoTerminal に入っている Mulmo App、そしてできる3つのこと — 使う、入れる、作って人に渡す。
---

# Mulmo App と MulmoKit

**Mulmo App** は、文字ではなく画面で答えるアプリです。セルのエージェントがツールとして呼び、返したものが
セルの横の [Canvas](glossary.html#gui-panel) に描かれます。グラフ、フォーム、書類、写真の編集画面、
スプレッドシートなどです。エージェントを通さず、自分で開くこともできます。

**MulmoKit** は Mulmo App を作るための道具一式です。MulmoTerminal も
[MulmoClaude](https://github.com/receptron/mulmoclaude) もこれで作られているので、1つの Mulmo App が
両方で動きます。

![Canvas に出た Mulmo App：ワークスペースのセルから呼んだ @gui-chat-plugin/weather の天気予報](../images/installed-plugin-canvas.png)

{: .note }
> Mulmo App は以前**プラグイン**と呼ばれていて、コマンド・設定・コードでは今もその名前です。
> `mulmoterminal plugin add`、**設定 → 入れたプラグイン**、ツールグループ `plugins` などです。
> このガイドでは「プラグイン」と「Mulmo App」は同じものを指します。

## Mulmo App の中身 {#parts}

| 部分 | 役割 |
|---|---|
| **ツール** | エージェントが呼ぶもの。名前、いつ呼ぶかの説明、受け取る引数を持ちます。呼ばれたときの処理は MulmoTerminal のサーバで動きます。 |
| **View** | ツールの答えを Canvas に描くカード。カードのボタンからツールをもう一度呼べるので、見るだけでなく操作できます。 |

1つの Mulmo App は、npm のパッケージ1つ（または GitHub のリポジトリ1つ）です。アプリと、それを動かす
ホストとの取り決めである [gui-chat-protocol](https://github.com/receptron/gui-chat-protocol) に従って
いるので、同じパッケージが MulmoTerminal でも MulmoClaude でも読み込まれます。

## MulmoKit {#mulmokit}

| 部品 | 中身 |
|---|---|
| [`gui-chat-protocol`](https://www.npmjs.com/package/gui-chat-protocol) | 取り決め。Mulmo App を書くための型と、ホストがアプリに渡す実行環境（専用のデータフォルダ、`fetch`、ログ） |
| [`create-mulmoclaude-plugin`](https://www.npmjs.com/package/create-mulmoclaude-plugin) | 雛形。`npx create-mulmoclaude-plugin <名前>` で、そのまま動く見本のアプリができます |
| [`@mulmoclaude/core`](https://www.npmjs.com/package/@mulmoclaude/core) | 共通の部品。MulmoTerminal と MulmoClaude が使う、入れる処理と読み込む処理もここにあります |

## MulmoTerminal に入っている Mulmo App {#bundled}

最初から入っていて、何も足さずに使えます。

- **書類とページ** — Markdown の書類、HTML のページ、フォーム
- **データ** — 数式の入るスプレッドシート、グラフ、コレクション（帳簿を含む）、Google カレンダー
- **画像とメディア** — 画像の生成、写真のレタッチ、レイヤーでの画像づくり、ベクターの描画とアニメーション、
  動画の編集、MulmoScript の動画とスライド、ジングル
- **3D** — ShapeScript のモデル、ソリッド（B-rep）の部品

それぞれでできることは[全機能リスト](feature-list.html)にあります。

## できる3つのこと {#three-ways}

### 1. 使う {#use}

- **エージェントに頼む。**「この CSV をグラフにして」「~/Desktop/a.jpg をレタッチして」と言えば、アプリを
  呼んで Canvas にカードが出ます。どのセルでどのアプリが使えるかは、セルを起動したフォルダで決まります
  （[どのディレクトリで起動するか](basics.html#launch-dir)）。ワークスペースで起動した Claude・Codex・
  Copilot のセルなら全部使えます。
- **自分で開く。** Canvas の **アプリ** ボタンに、そこで開けるアプリが並びます（公開したりアカウントで操作したり
  するツールは除かれます）。選んでフォームを埋めます。
- **シェルから。** `mulmoterminal app list` で一覧を見て、`mulmoterminal app <名前> '<引数の JSON>'`。

詳しくは[プラグインを入れる → どのセルで使えるか](installed-plugins.html#which-cells)。

### 2. 入れる {#install}

npm や GitHub の release で公開されている他の人の Mulmo App は、[ワークスペース](glossary.html#workspace)に
入れます。

- **設定 → モデルとサーバ → 入れたプラグイン**で、**プラグインを足す**にパッケージ名（または
  `github:owner/repo#タグ`）を入れ、**確かめる**、**入れる**の順に押します。
- ターミナルなら `npx mulmoterminal@latest plugin add <npm の名前 | github:owner/repo#タグ>`。

動いている MulmoTerminal は少しすると読み込みます。入る先はワークスペースのプラグイン台帳で、MulmoClaude も
同じものを読みます。両方のアプリが同じワークスペースを使っていれば、両方で使え、保存したデータも1つです。

詳しくは[プラグインを入れる](installed-plugins.html)。どのセルで使えるか、データの置き場所、外し方、
読み込まれないときに確かめることがあります。

### 3. 作って人に渡す {#make}

コードを知らなくても始められます。**設定 → 入れたプラグイン**で **プラグインを作る** を押すか、セルの
エージェントに「Mulmo App を一緒に作りたい」と頼んでください。同梱のスキル `mulmoterminal-plugin-create` が
次のように進めます。

1. 何のためのアプリかを一問ずつ聞きます — エージェントがいつ呼ぶか、何を教えてもらう必要があるか、カードに
   何を出すか。最後に全体の計画を見せ、承認を待ちます。
2. セルのフォルダに MulmoKit の雛形からアプリを書き、ビルドします。
3. ワークスペースに入れて実際に呼び、Canvas にカードを出します。
4. 変更を頼むたびに、ビルド・入れ直し・試すを繰り返します。

人に渡すには、次のどちらかで公開します。

| 方法 | すること | 受け取る人が入れるときに打つもの |
|---|---|---|
| **GitHub の release** | フォルダを lockfile（`yarn.lock` か `package-lock.json`）ごと GitHub のリポジトリにコミットし、`package.json` の版のタグを push します（`git tag v0.1.0 && git push origin v0.1.0`）。雛形に入っている release のワークフローがビルドし、パッケージを release に付けます。lockfile が無いときと、タグが版と合わないときは止まります（[公開する](installed-plugins.html#publish)）。 | `github:you/my-app#v0.1.0` |
| **npm** | フォルダで `npm publish --access public`（npm のログインとワンタイムコードを聞かれます）。 | `@you/my-app` |

受け取る人は、それを MulmoTerminal の **設定 → 入れたプラグイン** に貼るか、
`npx mulmoterminal@latest plugin add …` を実行します。MulmoClaude を使う人は MulmoClaude から同じように
入れられます。エージェントに「人に渡したい」と頼めば、どちらの方法も手伝います。何かを作ったり公開したり
する手順の前には毎回確認を取ります。npm の publish は、ログインとワンタイムコードを聞かれるのであなたが実行します。
どこまで進めるかは[エージェントと一緒に作る](plugin-development.html#skill)にあります。

詳しくは[プラグインの開発](plugin-development.html)。アプリがどう入り、読み込まれ、呼ばれ、描かれるか、
開発の回し方、出てこないときに確かめることがあります。コードそのものは、雛形の README と
gui-chat-protocol の [Build a Mulmo App](https://github.com/receptron/gui-chat-protocol#build-a-mulmo-app)
から始めてください。

## 関連

- [プラグインを入れる](installed-plugins.html)
- [プラグインの開発](plugin-development.html)
- [共有アプリ](shared-apps.html) — 別のものです。他の人が**ブラウザで**使い、データはネット上に置かれるアプリ。
  Mulmo App は MulmoTerminal や MulmoClaude の中で動きます。
- [用語集：Mulmo App・MulmoKit](glossary.html#mulmo-app)

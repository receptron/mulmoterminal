---
title: claude-ollama でローカルモデルを動かす
layout: default
parent: 設定
grand_parent: 日本語
nav_order: 6
description: claude-ollama で Claude Code をローカルモデル（Ollama）に接続する手順。
---

# claude-ollama でローカルモデルを動かす
{: .no_toc }

`claude-ollama` は、**クラウドを一切使わず、手元の [Ollama](https://ollama.com) モデルで Claude Code を動かす**ための一発起動コマンドです。API キー不要・オフライン可。

> これは MulmoTerminal の Web UI ではありません。mulmoterminal パッケージに入っている別のコマンドで、**ふつうの `claude`（Claude Code CLI）を Ollama に向けて、いま使っているターミナルで起動します**。セルからローカルモデルを選びたいときは、[カスタムエージェント](config.html#custom-agents)として登録してください。

## 前提

- [Ollama](https://ollama.com/download) が入っていること。**サーバが 0.31 以上**である必要があります。`ollama` コマンドの版ではなく、動いているサーバの版を `curl http://localhost:11434/api/version` で確かめてください（両者がずれていることがあります）。
- Claude Code（`claude`）が入っていること（`npm install -g @anthropic-ai/claude-code`）
- 使うモデルを pull 済みであること（`ollama pull qwen3:4b`）

## 使い方

1. モデル名を付けて実行します。

   ```bash
   # npx（インストール不要）
   npx -p mulmoterminal claude-ollama qwen3:4b

   # または mulmoterminal をグローバルにインストールして
   npm install -g mulmoterminal
   claude-ollama qwen3:4b
   ```

   モデル名の後ろに書いたものは、そのまま `claude` に渡ります。

   ```bash
   claude-ollama qwen3:30b-a3b "このモジュールをリファクタして"
   ```

2. いつもどおり Claude Code を使います。Claude Code を終了すると、`claude-ollama` が起動した Ollama のサーバも止まります。

**うまくいったかの確かめ方:** Claude Code が開く前に、`starting a private Ollama server on 127.0.0.1:<ポート> (context 32768)…` と `launching Claude Code on qwen3:4b …` が表示されます。モデルをまだ pull していないときは、そこで止まり、実行すべき `ollama pull` のコマンドを表示します。

## 何をしているか（3点セット）

Claude Code は Ollama 0.31 以上にそのまま繋がります。ただし、**小さなローカルモデルをきちんと動かすには次の 3 つの設定が要ります。`claude-ollama` はこれを自動で行います。**

1. **大きなコンテキスト** — 専用のポートで `OLLAMA_CONTEXT_LENGTH=32768` の `ollama serve` を起動します。既定の 4096 では Claude のシステムプロンプトが溢れ、2ターン目でセッションが落ちます。**すでに動いている Ollama（11434）は触りません**。終了時に自動で止めます。
2. **システムプロンプトを小さくする** — `claude --bare --disable-slash-commands` を付けて、スキル・プラグイン・MCP・フックを外します。これでプロンプトが **約 16000 から約 400 トークン**に減ります。**これが無いと、小さなモデルはツールを使わず、ありきたりの返事をしてしまいます**（動かない一番の原因です）。
3. **環境変数** — `ANTHROPIC_API_KEY` を外し（残っていると base URL より優先される）、`ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN=ollama` / `ANTHROPIC_MODEL` / `ANTHROPIC_SMALL_FAST_MODEL`（＝同じモデル）/ `CLAUDE_CODE_MAX_OUTPUT_TOKENS=8000` を設定します。

## モデルの選び方

- **`qwen3:4b`（軽量）/ `qwen3:30b-a3b`** は、ツールを使うやり取りを何往復も続けられることを確かめています（ファイルを作り、読み戻し、報告する）。
- **`llama3.1:8b` は使えません。** 1 回きりのツール呼び出しはできますが、ツールの結果を受け取る往復で壊れます（Ollama のチャットテンプレートが `assistant\n\n` を混ぜてしまうため）。
- **ほかのモデルを試すときは、ツールを使う作業を何往復かさせて確かめてください。** 質問に 1 回答えられるだけでは判断できません。

## 注意点

- **速さはモデルとマシンによります。**qwen3:4b でも、ツールを使うターンは負荷次第で数十秒〜数分かかることがあります（完走はします）。
- 毎回専用サーバを立てるため、モデルの**初回ロード**が入ります（初回ターンが遅い）。その代わり、コンテキストは確実に大きくなります。

---

← [OpenRouter で別のモデルを使う](providers.html) ／ [日本語ガイドの目次](index.html)

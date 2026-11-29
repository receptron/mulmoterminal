---
title: Local models with claude-ollama
layout: default
parent: Settings
grand_parent: English
nav_order: 6
description: Run Claude Code against a fully local model with claude-ollama and Ollama.
---

# Local models with claude-ollama
{: .no_toc }

`claude-ollama` is a one-command launcher that runs Claude Code **fully locally against a
[Ollama](https://ollama.com) model** — no cloud, no API key, works offline.

> This is not the MulmoTerminal web UI. It is a separate command, shipped in the mulmoterminal
> package, that starts plain `claude` (the Claude Code CLI) in your terminal, pointed at Ollama. To
> pick a local model from a cell instead, add it as a [custom agent](config.html#custom-agents).

## Prerequisites

- [Ollama](https://ollama.com/download) installed, **server 0.31 or newer**. Check the version of
  the server that is running, not of the `ollama` command (the two can differ):
  `curl http://localhost:11434/api/version`.
- Claude Code (`claude`) installed (`npm install -g @anthropic-ai/claude-code`).
- The model pulled (`ollama pull qwen3:4b`).

## Usage

1. Run it with the model name:

   ```bash
   # via npx (no install)
   npx -p mulmoterminal claude-ollama qwen3:4b

   # or install mulmoterminal globally
   npm install -g mulmoterminal
   claude-ollama qwen3:4b
   ```

   Anything after the model name goes straight to `claude`:

   ```bash
   claude-ollama qwen3:30b-a3b "refactor this module"
   ```

2. Use Claude Code as usual. Quitting it also stops the Ollama server that `claude-ollama` started.

**How to tell it worked:** before Claude Code opens, the command prints
`starting a private Ollama server on 127.0.0.1:<port> (context 32768)…` and then
`launching Claude Code on qwen3:4b …`. If the model is not pulled yet, it stops and prints the
`ollama pull` command to run.

## What it sets up (three things)

Claude Code can talk to Ollama 0.31+ directly. But **a small local model only works well with
three settings, and `claude-ollama` makes them for you**:

1. **A big context** — a dedicated `ollama serve` on a private free port with
   `OLLAMA_CONTEXT_LENGTH=32768`. The 4096 default overflows Claude's system prompt and the
   session dies on the second turn. **Any Ollama you already run (11434) is left untouched**, and
   the private server is stopped when you exit.
2. **A minimal system prompt** — `claude --bare --disable-slash-commands`, dropping
   skills / plugins / MCP / hooks. This shrinks the prompt from **~16000 to ~400 tokens**.
   **Without it, a small model drowns and answers generically instead of using tools** — the
   number-one reason it "doesn't work".
3. **The env recipe** — remove `ANTHROPIC_API_KEY` (if present it outranks the base URL) and set
   `ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN=ollama` / `ANTHROPIC_MODEL` /
   `ANTHROPIC_SMALL_FAST_MODEL` (the same model) / `CLAUDE_CODE_MAX_OUTPUT_TOKENS=8000`.

## Choosing a model

- **`qwen3:4b` (light) / `qwen3:30b-a3b`** complete a multi-turn tool loop (create a file, read
  it back, report) cleanly.
- **`llama3.1:8b` does not** — it returns a valid one-shot tool call but breaks inside the
  multi-turn loop (its Ollama chat template leaks an `assistant\n\n` prefix on the tool-result
  turn).
- **To judge another model, give it a real task that uses tools over several turns.** A model that
  answers one question can still fail there.

## Caveats

- **Speed depends on the model and machine.** Even qwen3:4b can take tens of seconds to a few
  minutes per tool-using turn under load (it does complete).
- A fresh dedicated server reloads the model (slower first turn) but guarantees the big context.

---

← [Using another model via OpenRouter](providers.html) / [English guide index](index.html)

---
name: mulmoterminal-app
description: Call a MulmoTerminal app (a GUI tool such as retouchPhoto, presentChart or an installed plugin) BY NAME when the user asks for that app and you were not given it as a tool, through the `mulmoterminal app` command; its card opens on this cell's Canvas. Use ONLY when the user names the app ("use retouchPhoto on ~/a.jpg", "open the photo retouch app", "show this with presentChart") — never to pick an app on your own. Works in whatever language the user writes in.
---

# Call an app the user named

MulmoTerminal's apps are its GUI tools — charts, documents, the photo retouch, installed plugins. A
cell is handed only the tool groups its folder switched on, so the app the user asks for may not be
among your tools. `mulmoterminal app` calls it anyway, for this cell, and its card opens on this
cell's Canvas, exactly as if you had called it as a tool.

## 0. Only when the user asked for the app

- The user names an app ("retouchPhoto", "the photo retouch app", "presentChart"). Not when you
  think an app would help ("make a chart of this" names none): then suggest the app and wait for a
  yes.
- **If you already have it as a tool** (a tool name ending in `__<app name>`, such as
  `mcp__mt__presentChart`), call that tool. This skill is for the case where you do not.

## 1. The command

Use `mulmoterminal app` when `mulmoterminal --help` lists an `app` command. Otherwise use
`npx -y "mulmoterminal@>=15.4.0" app` (the first release that has it; npx says when no such version
is published yet — then tell the user the command is not available). Inside an agent cell it
already knows the server and the cell (`MULMOTERMINAL_PORT`, `MULMOTERMINAL_SESSION_ID`); do not
pass `--port` or `--session` unless the command says one is missing.

The examples below write `mulmoterminal app`; use the same form you chose here. For an app named
`list`, `describe` or `call`, write `mulmoterminal app call <name>`.

## 2. Find the app and what it takes

```bash
mulmoterminal app list                 # every app: its name, its group, what it is for
mulmoterminal app describe retouchPhoto  # what it is for, and its arguments as a JSON Schema
```

Match what the user said to a name from the list. If two could fit, ask which one. Always run
`describe` before the first call of an app in this conversation: build the arguments from its
schema, with every `required` field, and do not invent fields it does not list.

## 3. Call it

Pass the arguments as one JSON object on standard input, so no quoting can break them:

```bash
mulmoterminal app retouchPhoto - <<'JSON'
{"imagePath": "/Users/me/Desktop/photo.jpg"}
JSON
```

- File paths: as the schema says (absolute is always safe). Check the file exists before calling.
- The command prints what the app answered — read it as a tool result — and exits 0. Then tell the
  user the card is on this cell's **Canvas** (the cell's Canvas button opens it if it is closed).
- Call it once. An app can take a while; if the command says it did not answer in time, the app may
  still finish and show its card, so tell the user that instead of calling again.

## 4. When it is refused

Say what the command printed, in the user's words, and stop. Do not retry another way: do not post
to the server's `/api/...` yourself, and do not try a different app in its place.

- **exit 2** — the command was given something wrong (no app name, the arguments are not a JSON
  object). Fix that and call once more.
- **"no app is named …"** — the name is not in `mulmoterminal app list`. Check the spelling against
  the list, or ask the user which app they meant.
- **"publishes or acts in the user's account"** — that app (sharing an app, a ShapeScript) keeps its
  permission prompt and is not offered here. Tell the user to switch its tool group on for this
  folder and restart the agent, so it can be called as a tool, with its prompt.
- **"is not an app"** — it starts or drives other sessions; it is not offered this way.
- **"is not available to this session"** (exit 1) — this cell was started limited to some tool
  groups, and this app is in another. The user can switch the group on for this folder and restart the agent.
- **"MulmoTerminal is not answering"** — the server is not running at that port; tell the user.

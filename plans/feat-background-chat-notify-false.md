# feat: `spawnBackgroundChat` `notify: false` (#4046, first half)

## What

A session started with `spawnBackgroundChat { notify: false }` raises no "finished" alert:
no attention sound in the browser and no Web Push to the phone. "waiting" alerts (a permission
prompt or a question) are left as they are — a worker blocked on input is the one case a human may
need to step in, and the reporter asked to keep it. Whether one is raised at all is the agent's: one
that does not report being blocked (see docs/agent-capability-matrix.md) raises none, with or without this.

`reveal: false` (keep the enlarged cell when the worker's cell is added) is the second half
of #4046 and a separate PR.

## Shape

- `common/quietNotify.ts` — the pure rule `silencedByQuiet(kind, quiet)`, read by both sides,
  so the server's push gate and the browser's sound gate cannot disagree on which kinds a
  quiet session drops.
- `parseBackgroundChat` — `notify` is true unless the body says exactly `false`.
- `server/session/registry.ts` — `quiet-sessions.json`, an append-only id log like
  `background-sessions.json`. Persisted because tmux keeps the agent running across a server
  restart, and a live-only flag would start alerting again after one.
  `pushClassification` returns `quiet` with the other two, after all three logs hydrate.
- `notifyTaskFinished` — returns before sending when `silencedByQuiet(kind, quiet)`.
- `sessionRow` / `publishActivity` — the row carries `quiet`, and a remote host's row copies it,
  so the browser's player skips the beep. `askingForUser` (`src/composables/missedAttention.ts`)
  keeps a quiet finished turn from setting the missed ring, including on the first row after a reload.
- `server/index.ts` awaits `quietSessionsHydrated` before listening: rows read the mark synchronously.

## Decisions

- Silenced kinds: `finished` only. `waiting` is kept (reporter's answer on the issue).
  `session-exited` and `worker-failed` are left alone: both are opt-in or failure signals.
- A quiet session's finished turn leaves the attention flag up, so a dialog on its next turn has no
  rising edge. `notifyKindOf` announces a quiet session's dialog when it is entered from another
  event; ordinary sessions keep treating the two as one alert, since their finish was heard.
- A second permission prompt in the same turn stays silent in the browser, for quiet and ordinary
  sessions alike, as before this change: the row cannot tell a new dialog from the same one shown
  again (viewing a cell clears the flag, and hiding it raises it again). Telling them apart needs a
  per-dialog id on the row; that is a separate issue. The phone push is sent for each one.
- The push gate sits after the roster's reply cache write, so a silenced turn still updates the reply.
- The confetti on a finished turn is not changed: it is not a notification setting.
- Two servers sharing one home: each reads `quiet-sessions.json` once at boot, so a session marked
  by one after the other booted still alerts on the other. `background-sessions.json` and
  `failed-workers.json` already behave this way; making all three marks consistent across servers
  is a separate change.
- No MulmoClaude counterpart exists for this field; it is a MulmoTerminal-only option, like `agent`.

# fix: chat view server defects 1 and 2 (#3626)

The server half of #3626. Defects 3 and 4 (ChatView focus, the pending echo) are a separate PR.

## Defect 1 — a dialog over an unread mark never reads as blocked

Chain, traced:

1. A tiled (not active) cell's turn ends: `Stop` gives `waiting: true`, event `Stop` — the unread mark.
2. The next prompt: `UserPromptSubmit` gives `working: true`; the record's event becomes
   `UserPromptSubmit`, `waiting` stays true (on purpose: the grid keeps the unread mark through the
   next turn, see `chatStatusOf`).
3. The turn hits a permission prompt / AskUserQuestion: `Notification` asks `waiting: true`.
   `nextActivity` sees the flag unchanged and returns null, so the event stays `UserPromptSubmit`.
4. The UI's `activityStatus(working, waiting, event)` reads `waiting` + not-`Notification` as `done`;
   `chatStatusOf` turns `done` + working into `working`. The chat shows "Working…" with no dialog.

The covered view frame (`applyViewFrame`) did the same `setWaiting(true, "Notification")` and hit the
same no-op.

### Choice

A Notification that may hold a dialog becomes its own effect, `{ kind: "dialog" }`, applied by a new
`raiseDialog(id)`: `nextDialogActivity` writes `waiting: true` under the `Notification` label even when
`waiting` is already true under another label, and is a no-op only when the session already reads as
blocked. The covered frame calls `raiseDialog` too.

Rejected: clearing the unread mark on a new prompt. That changes what the grid shows for every tiled
cell (the mark is kept through the next turn deliberately), which is not this bug.

The idle nudge (`idle_prompt`) stays a plain `waiting: true`. It holds no dialog, and relabelling an
unread finished turn to `Notification` a minute later would turn "done" into "blocked".

### What else reads the row

- Attention sound (`notifyKind.ts`): keys on `waiting` rising or `working` dropping. Neither happens
  on the relabel, so no new sound. Pinned in `notify-kind-from-server.spec.ts`.
- Web Push: `pushKindFor` decides from the hook event, independent of the row. Unchanged.
- Roster, favicon, cell header: read `activityStatus`; they now show blocked for this case, which is
  the intended effect.
- Reap: `waiting` true is the long grace either way; a relabel re-arms it.

Left out: a beep for a dialog that opens over an unread mark (no beep before, none now).

## Defect 2 — the clear gate's idle ignored the idle nudge

`session-input.ts` required the newest hook event to be `Stop`. About a minute into an idle, Claude's
`idle_prompt` Notification moves it to `IDLE_PROMPT_EVENT`, which also means the box is free. The rule
moves to `server/session/input-box-free.ts` (`inputBoxFreeAfter`) and accepts both. `app-routes.ts`
`idleNudge` already reads `IDLE_PROMPT_EVENT` as "no dialog"; nothing reads it differently.

## Specs

- `activity-transition.spec.ts`: `nextDialogActivity`.
- `activity-flag.spec.ts`: `dialogEffect`.
- `activity-hook.spec.ts`: dialog vs idle-nudge effect.
- `notify-kind-from-server.spec.ts`: unread, prompt, dialog → blocked; no extra sound; idle nudge
  leaves done.
- `lifecycle.spec.ts`: `raiseDialog` publishes over an unread mark, once.
- `pty-connection-covered.spec.ts`: covered frame raises the dialog.
- `input-box-free.spec.ts`: the gate's rule.

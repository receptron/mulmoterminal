# fix: chat view Stop and interrupts (#3631, group A)

Items 1–3 of #3631. Each was first checked for whether it can happen; only the real ones are fixed.

## 1. Stop over a closed terminal socket — real, fixed

Chain: Stop button (`ChatView.vue` `interrupt`) → `TerminalCell.vue` `interruptChat` → `insertText`
over the browser's terminal WebSocket. With the socket not open, `insertText` calls
`reportDroppedInput` (whose notice is drawn in the terminal the chat covers) and returns — and the
chat set `stoppedAt` anyway, so it showed the turn as stopped. Its reads and sends go over HTTP and
keep working, so the next message was typed into the turn that was still running.

Fix: `insertText` returns whether the text reached an open socket; `interruptChat` returns that and
schedules no Ctrl-C when the Escape was dropped; the chat takes `interrupt` as a prop returning the
result and, on `false`, keeps the turn shown as running and says Stop did not get through.

## 2. Stop at the end of a turn, then a quick send — real, fixed on the host

What Claude Code does, read from its bundled source (not run): at the prompt every Ctrl-C empties the
box AND arms a "press again to exit" window (the double-press hook, `CLAUDE_EXIT_WINDOW_MS` here); a
second Ctrl-C inside it exits. Nothing else disarms it, so the old comment in `TerminalCell.vue` ("on
an empty box it only arms the hint, which the next thing typed disarms") was wrong on both counts.
#572 observed that a Ctrl-C on an empty box changes nothing visible, which is consistent: it pressed
once.

Chain: Stop on a turn whose `Stop` hook has already arrived → Escape (nothing to interrupt) → Ctrl-C
after `CLEAR_BOX_AFTER_MS` (arms the window) → the chat holds sends only until `STOP_SETTLE_MS` → a
send then reaches `sendChatToSession`, whose gate reads the session as idle (`working: false`, newest
event `Stop`) → it writes its own clearing Ctrl-C well inside the window: Claude Code exits.

Fix, on the host, where the second Ctrl-C is decided: `write-to-session.ts` records when a Ctrl-C last
reached each PTY (the browser's keys via `noteInput`, the host's own writes via `writeToSession`),
and both clearing senders (the chat's gate in `session-input.ts`, the phone's `canClearBox` in
`hostBindings.ts`) skip the clear inside the window plus a margin (`ctrl-c-exit-window.ts`). Skipped,
not delayed: the Ctrl-C that armed the window has just emptied the box.

## 3. "Working…" coming back after an interrupt, and the reads that go on — not a defect

- The claimed mechanism is a later row landing after the interruption record while the status stays
  `working`. Checked against every main-transcript interruption under `~/.claude/projects` on the
  author's machine: the next record that renders anything is almost always the next prompt; the rest
  are the agent visibly carrying on (a model reply and its tool results within seconds, so "Working…"
  is right), hidden meta records of a local command, or a synthetic "No response requested." written
  when the session was resumed much later by a new process. None shows a row arriving after an
  interruption while nothing runs.
- The reads every `FOLLOW_MS` until the next prompt do happen, and are load-bearing: the next prompt
  typed in the terminal leaves the status `working` → `working`, so the status watcher never fires and
  those reads are the only thing that finds the new turn. A spec now pins that.

## Not exercised

No live Claude Code session was run (no servers, no tmux, by instruction): the exit window and that
typing does not disarm it are read from the bundled source, not observed.

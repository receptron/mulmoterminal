# fix: chat view Stop and interrupts (#3631, group A)

Items 1–3 of #3631. Each was first checked for whether it can happen; only the real ones are fixed.

## Design: Stop is typed by the host

Stop used to send Escape and, `CLEAR_BOX_AFTER_MS` later, Ctrl-C over the browser's terminal
WebSocket, while the chat's sends go over HTTP and are typed by the host. Two transports with no
ordering between them is the root of items 1 and 2 (Codex, round 1 of the PR). Now `ChatView`'s Stop
posts `chatInterruptPath` (`common/chatSend.ts`); the host (`interruptChatSession` in
`server/session/session-input.ts`) writes Escape, then the Ctrl-C (Claude only), in the same
per-session queue (`queueOnSession`, lifted out of `createTerminalInputSender`) the chat's sends go
through. The chat holds its sends, and a second Stop, until that request has answered.

## 1. Stop over a closed terminal socket — real, fixed

Chain on the old code: Stop button → `TerminalCell.vue` `interruptChat` → `insertText` over the
terminal WebSocket. With the socket not open, `insertText` calls `reportDroppedInput` (whose notice is
drawn in the terminal the chat covers) and returns — and the chat set `stoppedAt` anyway, so it showed
the turn as stopped while its HTTP sends kept being typed into the running turn.

Now Stop no longer depends on that socket at all. The route answers 409 when the session has no live
terminal on the host, and a failed request is `false`: the chat then keeps the turn shown as running
and says Stop did not get through.

## 2. Stop at the end of a turn, then a quick send — real, fixed on the host

What Claude Code does, read from its bundled source (not run): at the prompt every Ctrl-C empties the
box AND arms a "press again to exit" window (the double-press hook, `CLAUDE_EXIT_WINDOW_MS` here); a
second Ctrl-C inside it exits. Nothing else disarms it, so the old comment in `TerminalCell.vue` ("on
an empty box it only arms the hint, which the next thing typed disarms") was wrong on both counts.
#572 observed that a Ctrl-C on an empty box changes nothing visible, which is consistent: it pressed
once.

Chain: Stop on a turn whose `Stop` hook has already arrived → Escape (nothing to interrupt) → Ctrl-C
(arms the window) → a send that follows reaches the chat sender, whose gate reads the session as idle
(`working: false`, newest event `Stop`) → it writes its own clearing Ctrl-C inside the window: Claude
Code exits.

Fix: `write-to-session.ts` records when a Ctrl-C key press last reached each PTY (the browser's keys
via `noteInput`, the host's own writes via `writeToSession`; a Ctrl-C byte inside a bracketed paste is
text and is not counted — the browser sends a paste as one input frame, so this is decided per frame).
No Ctrl-C the host writes goes out inside the window plus a margin (`ctrl-c-exit-window.ts`): both
clearing senders ask `hostMayClearBox` (the chat's gate in `session-input.ts`, the phone's
`canClearBox` in `hostBindings.ts`), and Stop's own Ctrl-C is skipped there too. Skipped, not
delayed: a clear's job was just done by the Ctrl-C that armed the window, and a prompt Stop leaves in
the box costs a merge (#572), where the second press costs the session.

Because Stop shares the chat's queue, a send after Stop is always judged after Stop's Ctrl-C was
written. The phone's sender has a queue of its own; its check and write are synchronous with each
other, as `noteInput` and the browser frame's write are, so the clock sees every Ctrl-C written
before the check. What no host rule can cover is a person pressing Ctrl-C in the terminal right after
a host clear: their key is not the host's to hold back.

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

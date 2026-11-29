# fix: chat view, the smaller UI defects (#3631 item 5)

Group C of #3631. Each sub-item was first shown real or dropped.

## (a) Tool-block open state follows position, not the turn — REAL, fixed

**Evidence.** The host's line budget evicts whole turns from the FRONT
(`evictOldestTurns` in `server/session/transcript/transcript-view.ts`), and the chat re-reads the
newest page while a turn runs. `openTools` was keyed `${turnIndex}:${blockIndex}`, and the `v-for`
keyed turns by `turnIndex`. With turns `[T1, T2]`, opening T2's tool block stores `1:1`; the next
page is `[T2, T3]`, so `1:1` now names T3. `ChatViewLayout.spec.ts` reproduced both directions
before the fix (T3 opened, T2 closed).

**Wire.** `/api/transcript/view` carries no record id or uuid — a turn is `{ at, rows }`, rows are
`{ kind, text, clipped?, call? }`. Adding one means changing every agent's renderer; not done.

**Fix.** `src/components/chatTurnKeys.ts`: a turn is named by `at` (the boundary record's own
timestamp) plus the head of its first row, JSON-encoded so no text can forge a separator, with a
repeat counter for turns that share both. The `v-for` keys and the tool-toggle keys use it.

**Left out.** On grok and cursor `at` is null, so two turns opened by the same prompt are told apart
by order, counted from the front; evicting the older of such a pair renames the newer.

## (b) The question pane hides the newest reply — REAL, fixed

**Evidence.** The scroller is `flex-1 min-h-0`; the question pane under it is `flex-none
max-h-[50%]`. When the pane appears, the scroller shrinks and keeps its `scrollTop`, so its bottom
goes behind the pane. Nothing re-sticks it: `showTurns` only scrolls when the page CHANGES. The spec
lays the scroller out (jsdom has no layout) and failed before the fix with the bottom of the conversation hidden.

**Wider than reported.** Everything under the scroller resizes it the same way: the checking and
blocked strips, the typed-not-sent / send-failed / paused notices, and the textarea's own
`resize-y`. So the rule sits on the scroller, not on the question pane: a `ResizeObserver` keeps
the bottom in view when the reader was at the bottom at their last scroll. The near-bottom test is
`src/components/chatScroll.ts` (same rule as before, now testable).

## (c) Two tabs on one cell: `entry.active` — NOT FIXED (costed no)

**Trace.** A pty entry has ONE socket. A second tab attaching runs `reattachPty`
(`server/session/pty/pty-connection.ts`): the old socket gets `superseded` and is closed, and
`handleClientFrame` drops any frame whose socket is not `entry.ws`. The superseded tab shows
"[detached — this session is open in another window]" and does not reconnect
(`reconnectPolicy.ts`, `sawExit`). So `entry.active` is not last-WRITER-wins but
last-ATTACHED-wins: only the newest tab's `view` frames count, and the hook route reads that one
value (`hook-routes.ts`, `const active = !!(entry && entry.active)`).

The case is real, for a dialog that opens AFTER tab A's chat came up: tab A shows the chat, tab B
attaches with the terminal enlarged, then a dialog opens. `active` is B's `true`, so `blocked` is
never raised. Tab A's chat asks the host about a dialog on its own only once, on entry
(`checkOnEntry`, which the question route serves to the chat whatever `active` says); after that
it asks only while the status reads `blocked`. So it keeps polling the transcript and reads
"Working…" with no question. A chat that comes up while the dialog is already open does find it.
Sending from A is still safe: the host refuses a send while a dialog is open (409 `dialog-open`,
the `dialog` outcome), so nothing is typed into the dialog. The attention mark, the sound and the
push are left as they are, out of scope with the rest of (c).

**Why not here.** A fix needs the server to know every viewer of a session and decide attention
from all of them, which the one-socket-per-session model rules out by design (two attached tabs
evicted each other in a reconnect storm). That is a per-viewer model on the server — every view
frame, the attach default, the disconnect path and the hook routes.

- *Buys:* a detached tab's chat shows a dialog the attached tab's terminal is showing.
- *Risk:* the attention flag and the sound/push are decided off `active` in several places; getting
  the aggregate wrong either beeps at a user who is looking, or hides a dialog nobody sees.
- *First establish:* whether a detached tab is a case worth serving at all (it already says it is
  detached, and stops reconnecting), and if so, whether the narrower step — the chat in a
  superseded tab saying it is detached — is enough.

## Specs

- `test/src/components/ChatViewLayout.spec.ts` — the two repros, each in both directions.
- `test/src/components/chatTurnKeys.spec.ts` — generated pages (seeded) that drop and add turns
  keep every surviving turn's key; uniqueness, separator forgery, null `at`, empty rows, clipping.
- `test/src/components/chatScroll.spec.ts` — near-bottom, both sides of the distance, non-finite.

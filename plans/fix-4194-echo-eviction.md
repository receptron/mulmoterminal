# fix #4194: a pending echo survives when its row's arrival evicts an older identical one

## Symptom

In the chat view, a just-sent message can show twice — the pending echo and the transcript row —
until the turn ends.

## Cause

`src/components/chatPending.ts` retired an echo when the number of user rows saying its text rose
above the count taken at send time. The host evicts whole turns from the front
(`server/session/transcript/transcript-view.ts`), so when the new row's arrival pushes out an older
turn holding the same words, the count stays the same and the echo stays beside its row.

## Fix

Remember a PLACE instead of a count: at send time, the end of the page on screen (`PageMark` — the
newest turn's key from `chatTurnKeys.ts` and how many user rows it had). An echo is retired when the
rows saying its text AFTER that place outnumber the same-text echoes ahead of it. A marked turn that
is no longer on the page was evicted from the front, so every turn left came after it.

A page asked for before the send still cannot retire an echo; it only moves the mark forward to what
that page held. It never moves it back: such a page can be older than the screen was, so a mark whose
turn it does not hold stays where it is.

## Verification

- `test/src/components/chatPending.spec.ts`: the existing cases, with assertions on the removed
  `seenBefore` field rewritten as which echoes stay and which retire, plus eviction cases.
- `test/src/components/chatPendingProperty.spec.ts`: generated conversations (sends, growing and new
  turns, eviction, pages asked for before a send), checked against when each row was written: an echo
  is retired only by a row written after it, never by a page asked for before it, and a later read
  never keeps one whose row is on the page. The seed is fixed and named in the test title.
- Differential run against the previous `chatPending.ts` on generated sequences: identical where no
  turn is evicted; with eviction the new code only retires echoes the old one kept.

## Known limit

Turns with no `at` that share a prompt are told apart by order (`chatTurnKeys.ts`), and evicting the
older of such a pair renames the newer. Then the mark is not found and every turn on the page counts,
so an echo can retire on an older identical row. Only agents that report no start time (grok, cursor)
with the same prompt sent repeatedly reach it — the case `chatTurnKeys.ts` already accepts.

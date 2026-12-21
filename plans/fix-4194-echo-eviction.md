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

Name ROWS instead of counting them. A row saying the echo's text is named by its turn's identity
(`turnIdOf` in `chatTurnKeys.ts`), its place among that turn's user rows (fixed while the turn is on
the page, since rows are only appended), and how many matching rows with that same name came before
it. That last count is taken over matching rows only, so a turn that does not say the text cannot
rename one that does (review round 2). The text itself is part of the name too, since two turns
can share an identity and a row taken for one text must not count as taken for another (round 3). Each echo keeps the rows saying its text that are NOT its own (`claimed`):

- the ones any newest-page refresh had shown before it was sent (`withShown`; pages loaded by
  scrolling back are not recorded, and nothing from a previous session), not only the page on screen —
  overlapping reads can reach the host in the other order, so a newer-numbered page can be OLDER than
  the one before it (review round 4);
- the ones on a page asked for before it was sent (such a page retires nothing);
- the ones already taken by an echo ahead of it.

An echo is retired by the first row saying it that nobody has claimed, and that row is then claimed
for every echo behind it. Evicted rows simply leave; a new row is a new name.

A first version remembered where the page ended and counted rows after it. Codex review (PR #4196
round 1) found it wrong in four ways — a page asked for before the send that had already evicted the
marked turn, prompts sharing the turn key's head, identical messages whose reservation outlived the
row that paid it, and a property test that never generated those interleavings. Claimed rows answer
all four: a row is claimed by name, only rows with the echo's own text are ever claimed, and a row
can be taken once.

## Verification

- `test/src/components/chatPending.spec.ts`: the existing cases, with assertions on the removed
  `seenBefore` field rewritten as which echoes stay and which retire; eviction cases; one case per
  sequence from review round 1.
- `test/src/components/chatPendingProperty.spec.ts`: conversations generated the way ChatView drives
  chatPending — reads are numbered when they start, snapshotted by the host at a later moment before
  they land (so two overlapping reads can be snapshotted in the other order), after sends or behind a
  newer read (dropped); an unchanged page is not applied; turns are evicted from the front. The oracle
  reads no PendingEcho field: per text, the retired messages must each match a distinct shown row the
  client could not know was older, and at least as many as can match a row written after them that no
  page asked for before them carried must have retired. Fixed seed in the title.
- The property fails against main's count rule; mutations (a stale page claims nothing, a taken row is
  not claimed onward, nothing claimed at send, the shown-row history ignored) each turn a spec red, and
  `ChatViewEcho.spec.ts` goes red when the view stops passing the history or passes the previous
  session's before the new one's first page.

## Known limits

- A row written just before the send that no page had shown yet looks exactly like the message's own
  row, and retires it. Nothing the client observes tells them apart. The count rule did the same when
  such a row raised the count. This rule also does it when an older identical row leaves at the same
  moment, where the count rule kept the echo — the same sequence as #4194 itself, in which keeping it
  was the bug, so the two cannot both be had.
- When the host widens its read window (no turn boundary in the first tail), older turns can come
  back into view, and an older row with the same words can retire the echo. The count rule did the same.
- The other way round: a read asked for before the send can still be answered after it and carry the
  message's own row, and `withSent` runs only once the send is acknowledged. That row is then taken as
  already there and the echo stays until the turn ends — conservative, and unchanged from before.
- Untimed turns (grok, cursor) that open with the same prompt AND both say the echo's text are told
  apart by order, so evicting the older renames the newer onto a claimed name and the echo stays until
  the turn ends rather than retiring early. The same holds when such a turn was only shown earlier and
  has since left the page, since the shown-row history still names it. Today ChatView is offered for Claude cells only.

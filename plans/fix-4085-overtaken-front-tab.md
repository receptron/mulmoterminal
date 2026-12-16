# fix: a front tab whose read was overtaken is not taken for a missing file (#4085, item 3)

## Problem

`showFront` opens the strip's front tab — on restore, and after the front tab is closed — and drops
the tab when its file did not arrive, taking that as a deleted file. A read overtaken by another
choice also does not arrive. So choosing a file while the front tab was still being read dropped
the front tab and read its neighbour, and that read overtook the choice the user had just made.

Two more shapes from #4088's review:

- (a) the restored front tab overtaken by choosing another file: the same drop.
- (b) that choice called off before landing (its tab closed): the strip kept a front tab nothing had read.

## Change

- `openTickets` counts the opens that have begun. `showFront` drops the tab only when no other open
  began during its attempt.
- `close` of a tab that is not in front: when it called off the most recently started open, still
  pending, and the front tab's own read had not landed (`frontReads`, recorded when `showFront`
  starts and cleared by any landing), the front tab is read again AT ONCE. It is recorded rather
  than inferred from an empty pane, because a tree move empties the pane on purpose. A tree move puts
  the file down through `tabs.putDown()`, which forgets that read: the move settles the strip itself.
  The same record decides whether `showFront` may drop a tab whose read found nothing, so a front
  read still out when the move puts the file down neither re-reads nor drops the tab.
- `opening` hears a front selection once. A neighbour tried after the front tab's file is found
  gone is read without it, so it cannot close a gallery opened meanwhile. Waiting for the
  called-off read to answer would run the pane's `opening` hook late and close a gallery opened since.

## Not here

A newer choice that FAILS rather than being called off leaves its error on screen and the front tab
unread. Reading the front tab again would clear that error, so the strip is left as is; it offers
the unread tab.

## Verified

`test/src/composables/useFilesTabs.spec.ts`, block "the front tab's read, overtaken by another
choice". The fake load now does what the real one does: a read overtaken while it is out does not
land. It models the order in which the second read has already taken a request id; the real load
also lets a newer choice overtake a read before that, once #4096 checks `navSeq` at landing. Run the
block with `useFilesTabs.ts` from `origin/main` to see which fail there.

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

- `openTickets` counts the opens that have begun, and `during` reports whether no other open began
  after this one (`last`).
- `showFront` drops the tab only when no other open began during its attempt.
- `open`: the latest open, called off by its tab closing, reads the strip's front tab again when that
  tab is not on screen (`frontLeftUnread`).

## Not here

A newer choice that FAILS rather than being called off leaves its error on screen and the front tab
unread. Reading the front tab again would clear that error, so the strip is left as is; it offers
the unread tab.

## Verified

`test/src/composables/useFilesTabs.spec.ts`, block "the front tab's read, overtaken by another
choice". The fake load now does what the real one does: a read overtaken while it is out does not
land. Run the block with `useFilesTabs.ts` from `origin/main` to see which fail there.

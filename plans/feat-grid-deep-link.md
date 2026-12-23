# Deep link to an existing cell: `/terminals?host=&session=` (#4123)

Since #4225 one case does add a cell: a session of this machine that the server started and no grid has taken
yet. See `feat-4225-overview.md`. What follows is as first agreed.

A status dashboard links to a hub of `remoteHosts`. The grid is browser state, so the link can only
bring a cell forward that this browser already holds. It adds no cell: showing one does exactly what
paging to it or enlarging it would (a cell on a page not shown yet mounts and reconnects, as on any page
change).

## Behaviour (agreed on the issue)

- `/terminals?host=<remoteHosts id>&session=<id>`: the cell for that session on that host is brought
  forward — enlarged when the grid is zoomed, its page shown otherwise (the same move as the command
  palette's terminal rows, `jumpTo`). The keyboard goes to it when its terminal is already attached; one
  still loading leaves the keyboard where it is, as every jump does (`sortEntrantFocus.ts`, #4097).
- In a sorted, tiled grid the linked cell is followed: a reorder that carries it off its page (a sort's
  statuses and priorities arrive after the load) brings its page back. The rule is stated as what it
  permits — only the order shown changing — so following ends on:
  - any input (a press, a key, a scroll, a click, a file dragged in, a drop, a paste, typed text), heard on `window` in
    capture so the grid's shortcuts cannot hide a key. A terminal taking the keyboard as it attaches is
    not input;
  - a change of page, zoom, sort or the stored cells;
  - another screen opening over the grid;
  - a frame in the page (a file or app preview), whose input never reaches this window.
- A page following turns is reported to the sort-focus guard (#4072) as the sort's own, for that patch
  only, so the tiles it brings on screen do not take the keyboard.
- A jump that turns the page (link, palette, board) drops a selection left on the old page, as paging does.
- A cell the server closed, kept until it would be shown (#4086), is not a link's match.
- `?host=<id>` alone: that host's first cell in the on-screen order.
- `?session=<id>` alone, or an empty `host`: the host is this machine.
- `host` is checked even when `session` is given: a link naming the wrong host matches nothing.
- No match, or a malformed query (a key given twice): nothing opens; a short "not in your grid" note.
- Adds no cell and starts nothing beyond what showing that page would.
- The two keys are removed from the URL at once with `router.replace` — no history entry, and a reload
  does not repeat the jump. Other query keys are kept.

## Shape

- `src/components/gridDeepLink.ts` (pure): read the link from a route query, find the target uid in the
  ordered cells, the query without the link's keys, and one step of following the target. Spec covers
  both directions.
- `src/composables/useGridDeepLink.ts`, called from `useGridJumps`: watches the route post-flush (leaving
  the office restores the grid's view in a pre-flush watcher), applies the pure rules, calls the grid's own
  `jumpToTerminal`, follows the target, and holds the note's state.
- `src/components/GridDeepLinkNotice.vue`, rendered from `App.vue` at the top (the restore-layout bar is at
  the bottom), + `src/i18n/gridDeepLink/*` (five languages).
- Docs: a short section in the features guide (en/ja).

## Out of scope

- Filtering the grid to one host (a separate, larger feature).
- Telling apart the machines behind one jump spoke that share a `remoteHosts` id.

# Deep link to an existing cell: `/terminals?host=&session=` (#4123)

A status dashboard links to a hub of `remoteHosts`. The grid is browser state, so the link can only
bring a cell forward that this browser already holds. Read-only navigation, never an action.

## Behaviour (agreed on the issue)

- `/terminals?host=<remoteHosts id>&session=<id>`: the cell for that session on that host is brought
  forward — enlarged when the grid is zoomed, its page shown otherwise (the same move as the command
  palette's terminal rows, `jumpTo`), and the keyboard put in it.
- `?host=<id>` alone: that host's first cell in the on-screen order.
- `?session=<id>` alone, or an empty `host`: the host is this machine.
- `host` is checked even when `session` is given: a link naming the wrong host matches nothing.
- No match, or a malformed query (a key given twice): nothing opens; a short "not in your grid" note.
- Never creates a session.
- The two keys are removed from the URL at once with `router.replace` — no history entry, and a reload
  does not repeat the jump. Other query keys are kept.

## Shape

- `src/components/gridDeepLink.ts` (pure): read the link from a route query, find the target uid in the
  ordered cells, and the query without the link's keys. Spec covers both directions.
- `src/composables/useGridDeepLink.ts`: watches the route while the grid is mounted, applies the pure
  rules, calls the grid's own `jumpToTerminal`, and holds the note's state.
- `src/components/GridDeepLinkNotice.vue` + `src/i18n/gridDeepLink/*` (five languages).
- Docs: a short section in the features guide (en/ja).

## Out of scope

- Filtering the grid to one host (a separate, larger feature).
- Telling apart the machines behind one jump spoke that share a `remoteHosts` id.

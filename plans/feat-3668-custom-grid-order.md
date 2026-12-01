# feat: user-defined grid orders (#3668)

## Goal

#3668 asks for one more cell order: working cells first, then finished / waiting cells newest
first by the time they reached that state. Rather than a fourth fixed mode, let the user define
orders themselves, any number of them, in the global config. The issue's order is then one
entry the `mulmoterminal-dirs` skill can write.

## Decisions (agreed on the issue)

- Orders are user-defined, and there can be several, each named.
- Ordering by time never applies to working cells. A working cell flips state with every tool
  call, and floating it on each flip would make the grid jitter.
- No Settings editor. The skill writes the config; the order menu, the command palette and the
  stored grid state are the only UI.

## Shape

In `~/.mulmoterminal/config.json`:

```json
"gridOrders": [
  {
    "id": "working-first",
    "label": "Working first, newest finished",
    "keys": [
      { "by": "status", "rank": [["working"], ["blocked", "done"], ["idle"]] },
      { "by": "statusChangedAt", "newest": true }
    ]
  }
]
```

- `status` ranks cells by attention state. Each inner list is one rank, so `["blocked", "done"]`
  mixes the two. A state the user did not list ranks after every listed one.
- `statusChangedAt` orders by when the cell entered its current state. `newest: false` is oldest
  first. Working cells are not timed: within one rank they all come before the timed cells and
  keep their manual order among themselves. (A constant key rather than "skip the comparison",
  which would make the comparator non-transitive when a rank mixes working with done.) A cell
  whose time is unknown counts as the oldest.
- `priority` is the directory's `orderPriority`, as the existing mode uses it.
- After the listed keys, ties fall to the manual order. Empty launch cells stay last in every
  order, as today; that level sits outside the keys.

The three existing modes become built-in key lists on the same comparator:
`auto` = status `[[blocked],[done],[idle],[working]]`, `priority` = `[priority]`,
`manual` = no keys.

The stored grid state (`grid_v2`) keeps `sortMode`; a user order is stored as `custom:<id>`.
An id that no longer exists in the config orders as `manual` without rewriting the stored
value, so fixing a typo in the config brings the order back. A build that does not know
`custom:` already falls back to `manual` (`asSortMode`).

## Where the time comes from

The server already stamps every activity change (`Activity.at`,
`server/session/activity/activity-transition.ts`) but publishes it nowhere. It goes on the
`sessions` row and the `/api/activity` snapshot as `changedAt`. The client keeps, per session,
the `changedAt` of the update that CHANGED the derived attention state (`activityStatus`), and
keeps the old value when an update leaves the state as it was. The rule is a pure function.

Server time rather than the browser's, so a reload re-seeds the same times. A remote host's
cells carry that host's clock; skew between machines is accepted.

## Steps (one PR each)

1. This plan, plus the comparator: `orderCells` driven by key lists, the three built-in modes
   expressed as key lists. Behaviour-preserving; checked against the old `orderCells` over
   generated inputs (`/refactor-safely`), and the generator and property kept as a spec.
2. `changedAt` on the wire and the per-session "entered this state at" fold, local and remote.
   No visible change on its own.
3. `gridOrders` in the global config (validated per entry, a bad entry dropped), the order
   menu and the command palette listing each user order, the `mulmoterminal-dirs` skill, and
   the ordering / config guides in both languages.

## Not included

- A keymap action per user order. `ORDER_ACTIONS` is a fixed list; addressing user orders from
  a key needs its own design.
- A Settings editor (decided above).
- Per-directory orders (`.mulmoterminal.json`). The order is a property of the grid, not of a
  directory.

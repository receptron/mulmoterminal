# spawnBackgroundChat `reveal: false` (#4046, second half)

## Goal

A coordinator that starts worker sessions with `spawnBackgroundChat` should not pull the user's view
away. Today the grid adopts the new session through `insertCellAfter`, which makes the new cell the
enlarged one (enlarged views) or turns to its page (tiled grid). With `reveal: false` the cell is
added and the view stays where it is.

The reporter works in the enlarged roster view, where every cell is mounted, so keeping `expanded`
is all they need (answer on the issue). `notify: false`, the first half, shipped in #4053.

## Design

- **Request**: `parseBackgroundChat` reads `reveal`; only a literal `false` opts out, like `notify`.
- **Where it is held**: on the unplaced mark itself. The browser places a server-spawned session
  from `GET /api/sessions/unplaced`, and the mark is cleared when a cell attaches, which is exactly
  the lifetime this needs. The log line `<id> <agent>` gains an optional third word `noreveal`.
  - A line without it is a revealing session, so every line written before this change, and every
    other caller of `markUnplacedSession` (scheduled chats, the phone, bot jobs), keeps today's
    behaviour.
  - An older server reading a new line takes the first two words and ignores the third.
- **Wire**: each `/api/sessions/unplaced` row carries `reveal: boolean`.
- **Browser**: a pure `insertCellUnrevealed` in `gridTabs.ts` inserts the cell as `insertCellAfter`
  does, then keeps the previous `page` and `expanded`. A full grid still returns the state
  unchanged. `insertFor(row.reveal)` picks it for a row whose `reveal` is exactly `false`, and
  `adoptUnplacedSessions` places every row through that choice.

## Decisions

- **Tiled grid**: the page stays too ("stay where I am"). The new cell then sits on a page that is
  not on screen and does not attach until the user turns to it. The agent is already running on the
  server, so the work goes on; only the cell's connection waits. The reporter does not use this view.
- **Keyboard focus stays with the user.** The enlarged views park every cell live and a tiled page
  renders its own, and attaching a terminal focuses it, so an unrevealed cell mounting would take
  the next key. `sweepPlacement.ts` marks each unrevealed cell's terminal before the render, and
  `attach` (`useTerminalConnections.ts`) skips its focus once for a marked slot, so focus never moves.
  Undoing the move afterwards was tried first and cannot work: a focused memo input closes on blur,
  and a mixed sweep decides by order. A mark whose cell did not mount (a tiled page not on screen)
  is dropped after the render.
- **Live adoption of other agents' workers**: a codex (or other non-claude) spawn publishes no
  `created` event, so a grid that stays connected adopts it on its next sweep. That predates this
  flag, which survives the wait on the mark; it is a separate change.
- **Other ways the view moves are out of scope**: an agent's drawing that enlarges its cell, and a
  browser-started chat that its own tab places (`useChatLauncher`), are not spawns through this
  route.
- **MulmoClaude has no counterpart** for `reveal` (or `notify`); the tool definition's divergence
  comment names both.

## Tests

- parser: default true, only literal false opts out.
- registry: the third word is written for `reveal: false` only, read back on hydration, and absent
  in an old-format line means reveal.
- route: the row carries `reveal`.
- `insertFor`: the unrevealed insert only for exactly `false`.
- `insertCellUnrevealed`: page and expanded kept in the tiled grid and in the enlarged views, the
  cell is added with the same uid as `insertCellAfter` would give, a full grid is unchanged.
- GridView: an adopted `reveal: false` row leaves `expanded` on the cell the user had enlarged.
- GridView, with stub terminals that focus themselves on mount: after a live `created` push the user's
  cell keeps focus for `reveal: false`, and an ordinary row takes it.
- `sweepPlacement`: a hold for each unrevealed cell actually placed, none for a revealed one or a
  full grid, and an unused hold dropped after the render.
- `attach` with a real slot: focuses normally, skips once for a held slot.
- GridView: a mixed sweep in either order leaves focus on the revealed cell, a focused input stays
  open, and an off-page worker's hold does not outlive the sweep.
- the served tool definition lists `notify` and `reveal` as optional booleans.

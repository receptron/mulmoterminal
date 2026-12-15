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
  not on screen and attaches when that page comes on screen: the user turns to it, or a sort that
  moves cells by itself (auto, priority) brings it there. The agent is already running on the
  server, so the work goes on; only the cell's connection waits. The reporter does not use this view.
- **Keyboard focus stays with the user.** The enlarged views park every cell live, a tiled page
  renders its own, and attaching a terminal focuses it, so an unrevealed cell mounting would take
  the next key. `placeUnplacedRow.ts` marks each unrevealed cell's terminal before it can render,
  and `attach` (`useTerminalConnections.ts`) skips its focus on that slot's first attach, whenever
  that is, so focus never moves. Undoing the move afterwards was tried first and cannot work: a
  focused memo input closes on blur, and a mixed sweep decides by order. Releasing the mark after
  the sweep's render was tried next and fails in a sorted tiled grid, where a late sort fact brings
  the cell on screen after the release. The cost of keeping it: jumping straight to an unrevealed
  worker that never rendered needs one click before typing into it.
  The mark lives in the page's memory: a browser reload before the worker first attaches drops it,
  and that cell then attaches like any restored cell.
- **A worker closed before its cell ever connects** (a tiled page not on screen) leaves the cell
  behind, and showing it later resumes the session. The removal decision travels on the cell's own
  socket, which such a cell does not have. The same happens on `main` to any off-page cell after a
  reload, and a fix needs a new notice carrying why the session ended: #4073. The enlarged views
  connect every cell and are not affected.
- **A cell already on the grid that a reorder brings onto the page also takes focus.** That happens
  on `main` without any background spawn, and fixing it changes every terminal's focus, so it is
  #4072, not this change.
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
- `placeUnplacedRow`: a hold for each unrevealed cell actually placed, none for a revealed one or a
  full grid, and the hold still there after the sweep for a cell that has not attached.
- `attach` with a real slot: focuses normally, skips once for a held slot.
- GridView: a mixed sweep in either order leaves focus on the revealed cell, a focused input stays
  open, and an off-page worker's hold waits for its first attach.
- the served tool definition lists `notify` and `reveal` as optional booleans.

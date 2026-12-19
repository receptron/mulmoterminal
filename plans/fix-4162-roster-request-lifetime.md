# fix #4162: roster detail requests outlive the cell that sent them

## Problem

`GridView.vue` keeps three per-cell caches for the cockpit roster (session detail, PR phase,
directory chrome). Each guards against out-of-order answers with a freshness number per key, and
the cleanup that retires a closed cell's entry walked the data map, not the number map:

- a key that had not answered yet kept its number through the cleanup, so its answer still landed
  after the cell had gone, and was kept for when the key came back;
- a key that had answered lost its number, so when it came back the numbering restarted, and an
  answer to a request sent before it left could carry a number the new requests reached. It was
  then applied as the newest.

The two directory caches had two more ways to outlive their cells (Codex, round 1 on #4164):

- the cleanup counted every cell's directory as in use, a remote cell's too, while only this
  machine's are fetched. A remote cell at the same path kept a departed local directory's entry and
  request alive, and its roster row read that entry by the bare path;
- a settings edit announced on `dir-config` fetched the colours of any directory, with no cell in
  it, and nothing retired that entry.

## Fix

- `latestRequests()` in `rosterCache.ts`: one counter shared by every key and never restarted, so a
  returning key never reuses a number; `retain(inUse)` retires the tracker's own keys, answered or
  not. The three caches use it, and `forgetClosedCells` retains each tracker on the same key sets
  as the data maps.
- `localCwds` in `GridView.vue`: the directories of this machine's cells. Phase and chrome are
  fetched, kept and retired on it, and a `dir-config` announcement refetches only a directory in it.
- `rosterRow` looks no directory up for a remote cell (`onThisMachine`).

## Tests

- `rosterCache.spec.ts`: the tracker in both directions.
- `rosterRow.spec.ts`: a remote cell looks no directory up; a local cell with an empty host still does.
- `GridView.spec.ts` ("across a cell leaving and coming back"): an answer from before the session
  left, an answer that lands while it is away, a phase answer that lands while only a remote cell is
  in the directory, and a `dir-config` announcement for directories no local cell is in.

Each change was removed in turn and a test went red, except the chrome tracker's `retain`: its
fetch goes through the shared dir-config cache, which no test here holds back.

// A new cell's number is past every number the grid holds, however the grid got here. Office mode
// places its cells at `nextUid` relying on it, with nothing checking that the number is free (#3672
// removed that check: a connection is filed under the cell's id now, never its number).
import { describe, it, expect } from "vitest";
import {
  closeCell,
  initialState,
  insertCellAfter,
  parseGridState,
  spareScriptCell,
  setSession,
  shellCell,
  type GridState,
} from "../../../src/components/gridTabs";
import { newOfficeChat } from "../../../src/components/officeCell";
import { seededRandom } from "../../helpers/seededRandom";

const SEED = 3672;
const RUNS = 200;
const STEPS = 40;

function step(state: GridState, random: ReturnType<typeof seededRandom>): GridState {
  const uids = state.cells.map((cell) => cell.uid);
  const anyUid = uids.length > 0 ? random.pick(uids) : -1;
  const op = random.below(6);
  if (op === 0) return insertCellAfter(state, anyUid, shellCell("/w"));
  if (op === 1) return closeCell(state, anyUid);
  if (op === 2) return insertCellAfter(state, anyUid, spareScriptCell(state.cells, anyUid, { source: "script", index: 0, label: "dev", cwd: "/w" }));
  if (op === 3) return newOfficeChat(state, "/w");
  // A cell with a session is what a re-read keeps; without these the re-read would keep almost nothing.
  if (op === 4) return setSession(state, anyUid, `00000000-0000-4000-8000-${String(random.below(1e12)).padStart(12, "0")}`);
  return parseGridState(JSON.stringify(state)) ?? state;
}

describe("nextUid", () => {
  it(`stays past every cell's number across inserts, closes, office chats and re-reads (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    for (let run = 0; run < RUNS; run += 1) {
      let state = initialState(null, null).state;
      for (let at = 0; at < STEPS; at += 1) {
        state = step(state, random);
        const uids = state.cells.map((cell) => cell.uid);
        expect(new Set(uids).size).toBe(uids.length);
        expect(uids.every((uid) => uid < state.nextUid)).toBe(true);
      }
    }
  });
});

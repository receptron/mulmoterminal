import { describe, expect, it } from "vitest";
import { canRedo, canUndo, mapHistory, recordEdit, redoEdit, startHistory, undoEdit, type EditHistory } from "../../../plugins/editorKit/editHistory";
import { seededRandom } from "../../helpers/seededRandom";

describe("editHistory", () => {
  it("undoes to the state kept before, and redoes back", () => {
    const one = { n: 1 };
    const two = { n: 2 };
    const kept = recordEdit(startHistory(one), two);
    expect(canUndo(kept)).toBe(true);
    const undone = undoEdit(kept);
    expect(undone.present).toBe(one);
    expect(canRedo(undone)).toBe(true);
    expect(redoEdit(undone).present).toBe(two);
  });

  it("records nothing for the state it already has", () => {
    const one = { n: 1 };
    const start = startHistory(one);
    expect(recordEdit(start, one)).toBe(start);
  });

  it("forgets what was undone once a new state is kept", () => {
    const history = undoEdit(recordEdit(startHistory("a"), "b"));
    const branched = recordEdit(history, "c");
    expect(branched.present).toBe("c");
    expect(canRedo(branched)).toBe(false);
    expect(undoEdit(branched).present).toBe("a");
  });

  it("records nothing for a state the editor calls the same", () => {
    const start = startHistory({ n: 1 });
    const sameN = (a: { n: number }, b: { n: number }) => a.n === b.n;
    expect(recordEdit(start, { n: 1 }, { same: sameN })).toBe(start);
    expect(recordEdit(start, { n: 2 }, { same: sameN }).present).toEqual({ n: 2 });
  });

  it("does nothing past either end", () => {
    const start = startHistory("a");
    expect(undoEdit(start)).toBe(start);
    expect(redoEdit(start)).toBe(start);
    expect(canUndo(start) || canRedo(start)).toBe(false);
  });

  it("keeps only the newest states past the limit", () => {
    const history = ["b", "c", "d", "e"].reduce<EditHistory<string>>((h, next) => recordEdit(h, next, { limit: 2 }), startHistory("a"));
    expect(history.past).toEqual(["c", "d"]);
    expect(undoEdit(undoEdit(undoEdit(history))).present).toBe("c");
  });

  // Against the plainest model there is, a list of kept states and where the editor stands in it, over
  // generated sequences of keeps, undos and redos.
  it("agrees with a list and a cursor over generated sequences", () => {
    const SEED = 4242;
    const random = seededRandom(SEED);
    let steps = 0;
    Array.from({ length: 200 }).forEach(() => {
      let history = startHistory(0);
      let states = [0];
      let at = 0;
      let next = 1;
      Array.from({ length: 1 + random.below(30) }).forEach(() => {
        const action = random.pick(["keep", "keep", "undo", "redo", "same"] as const);
        if (action === "keep") {
          history = recordEdit(history, next);
          states = [...states.slice(0, at + 1), next];
          at = states.length - 1;
          next += 1;
        } else if (action === "same") history = recordEdit(history, history.present);
        else if (action === "undo") {
          history = undoEdit(history);
          at = Math.max(0, at - 1);
        } else {
          history = redoEdit(history);
          at = Math.min(states.length - 1, at + 1);
        }
        expect(history.present).toBe(states[at]);
        expect(history.past).toEqual(states.slice(0, at));
        expect(history.future).toEqual(states.slice(at + 1));
        steps += 1;
      });
    });
    expect(steps).toBeGreaterThan(1000);
  });
});

describe("mapHistory", () => {
  it("rewrites every kept state where it stands, so the same steps undo and redo", () => {
    const history = { past: ["a", "b"], present: "c", future: ["d"] };
    expect(mapHistory(history, (state) => state.toUpperCase())).toEqual({ past: ["A", "B"], present: "C", future: ["D"] });
  });

  it("leaves a history with nothing to undo with nothing to undo", () => {
    expect(mapHistory(startHistory(1), (n) => n + 1)).toEqual({ past: [], present: 2, future: [] });
  });
});

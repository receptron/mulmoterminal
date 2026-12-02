import { describe, it, expect } from "vitest";
import {
  following,
  headOf,
  HELD_TURNS_MAX,
  holdsTooMany,
  reachesStart,
  walking,
  withNewestPage,
  withOlderFailed,
  withOlderPage,
} from "../../../src/components/chatEarlier";
import type { TranscriptTurn } from "../../../common/transcriptView";

// What the chat keeps above its newest page (chatEarlier.ts). The thing to pin is that a reader who
// walked back never gets a hole: every turn between the oldest one fetched and the newest one
// followed is on screen, whatever the newest page drops while they read.

const stamp = (i: number) => `2026-12-02T01:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}.000Z`;
const turn = (i: number): TranscriptTurn => ({ at: stamp(i), rows: [{ kind: "user", text: `prompt ${i}` }] });
const range = (from: number, to: number): TranscriptTurn[] => Array.from({ length: to - from }, (_, k) => turn(from + k));
const promptsOf = (turns: readonly TranscriptTurn[]) => turns.map((each) => each.rows[0]?.text);

describe("withNewestPage", () => {
  it("holds nothing and follows the page's own cursor until an older page is asked for", () => {
    const after = withNewestPage(following("c1"), range(3, 6), range(4, 7), "c2", false);
    expect(after).toEqual(following("c2"));
  });

  it("keeps the turns the newest page dropped, once the reader has walked back", () => {
    const walked = withOlderPage(walking(following("c3")), { status: "ok", turns: range(0, 3), older: null });
    const after = withNewestPage(walked, range(3, 6), range(5, 8), "c5", false);
    expect(promptsOf(after.held)).toEqual(promptsOf(range(0, 5)));
    // The walk's own cursor, not the page's: adopting "c5" would skip what is held.
    expect(after.cursor).toBeNull();
  });

  it("leaves no hole between what is held and the newest page, over many reads", () => {
    const PAGE = 4;
    const LAST = 40;
    let earlier = withOlderPage(walking(following("c")), { status: "ok", turns: range(0, 2), older: null });
    let shown = range(2, 2 + PAGE);
    for (let end = 2 + PAGE + 1; end <= LAST; end += 1 + (end % 3)) {
      const next = range(end - PAGE, end);
      earlier = withNewestPage(earlier, shown, next, "moved", false);
      shown = next;
      expect(promptsOf([...earlier.held, ...shown])).toEqual(promptsOf(range(0, end)));
    }
  });

  it("changes nothing when the page only grew at its end", () => {
    const walked = withOlderPage(walking(following("c3")), { status: "ok", turns: range(0, 3), older: null });
    expect(withNewestPage(walked, range(3, 6), range(3, 7), "c3", false)).toBe(walked);
  });

  it("does not hold a turn twice when the newest page comes back reaching further up", () => {
    // The host widened its read: the page that was [3, 4, 5] now starts at 1, inside what was fetched.
    const walked = withOlderPage(walking(following("c3")), { status: "ok", turns: range(0, 3), older: null });
    const after = withNewestPage(walked, range(3, 6), range(1, 7), "c1", false);
    expect(promptsOf([...after.held, ...range(1, 7)])).toEqual(promptsOf(range(0, 7)));
    // Everything held is on the page now: nothing is held, and nothing is drawn twice
    // ...and the cursor is the page's own again, since the walk's would ask for what the page holds.
    expect(withNewestPage(walked, range(3, 6), range(0, 7), "c0", false)).toEqual(following("c0"));
  });

  it("gives up the walk's cursor when the page widens with nothing held, as while the first page above is on its way", () => {
    // Asked for what is above turn 3, and not answered yet. The page then widens to start at 1:
    // the answer would bring 1 and 2 again, so the walk starts over from the page's own cursor.
    const asked = walking(following("c3"));
    expect(withNewestPage(asked, range(3, 6), range(1, 7), "c1", false)).toEqual(following("c1"));
    // A page that only moved forward keeps the walk: its answer joins what the page dropped.
    expect(withNewestPage(asked, range(3, 6), range(4, 7), "c4", false)).toEqual({ ...asked, held: range(3, 4) });
  });

  it("keeps an earlier turn that only reads like one on the newest page, on an agent that reports no time", () => {
    const untimed = (text: string): TranscriptTurn => ({ at: null, rows: [{ kind: "user", text }] });
    const walked = withOlderPage(walking(following("c")), { status: "ok", turns: [untimed("continue")], older: null });
    const shown = [untimed("fix it"), untimed("yes")];
    // The conversation goes on with another "continue": a different turn from the one held.
    const after = withNewestPage(walked, shown, [untimed("yes"), untimed("continue")], "moved", false);
    expect(promptsOf(after.held)).toEqual(["continue", "fix it"]);
  });

  it("tells apart two untimed turns opened by the same prompt, by what followed it", () => {
    const untimed = (prompt: string, reply: string): TranscriptTurn => ({
      at: null,
      rows: [
        { kind: "user", text: prompt },
        { kind: "assistant", text: reply },
      ],
    });
    const [a, b, c] = [untimed("continue", "did A"), untimed("continue", "did B"), untimed("continue", "did C")];
    const walked = withOlderPage(walking(following("c")), { status: "ok", turns: [untimed("start", "ok")], older: null });
    // The page moved on by one turn. Read by the prompt alone it looks like it did not move.
    const after = withNewestPage(walked, [a, b], [b, c], "moved", false);
    expect(after.held.map((each) => each.rows[1]?.text)).toEqual(["ok", "did A"]);
    // The turn still being written has grown, and is the same turn.
    const growing = untimed("continue", "did B, and then some more");
    expect(withNewestPage(walked, [a, b], [a, growing], "c", false)).toBe(walked);
  });

  it("lets go of everything when the new page shares no turn with the one shown", () => {
    const walked = withOlderPage(walking(following("c3")), { status: "ok", turns: range(0, 3), older: "c0" });
    // A /clear, or a jump too far to join: what is held is about another conversation.
    expect(withNewestPage(walked, range(3, 6), range(20, 22), "c20", false)).toEqual(following("c20"));
    expect(withNewestPage(walked, range(3, 6), [], null, false)).toEqual(following(null));
  });

  it("lets go of a long tail above a reader who is at the bottom, and never above one who is not", () => {
    const many = withOlderPage(walking(following("c")), { status: "ok", turns: range(0, HELD_TURNS_MAX), older: "c0" });
    const shown = range(HELD_TURNS_MAX, HELD_TURNS_MAX + 3);
    const next = range(HELD_TURNS_MAX + 1, HELD_TURNS_MAX + 4);
    expect(withNewestPage(many, shown, next, "moved", true)).toEqual(following("moved"));
    expect(withNewestPage(many, shown, next, "moved", false).held).toHaveLength(HELD_TURNS_MAX + 1);
  });
});

describe("the walk back", () => {
  it("puts an older page above what is held and takes its cursor", () => {
    const first = withOlderPage(walking(following("c6")), { status: "ok", turns: range(3, 6), older: "c3" });
    const second = withOlderPage(first, { status: "ok", turns: range(0, 3), older: null });
    expect(promptsOf(second.held)).toEqual(promptsOf(range(0, 6)));
    expect(first.cursor).toBe("c3");
    expect(second.cursor).toBeNull();
  });

  it("says nothing at the top while there is more to fetch, or when nobody walked back", () => {
    expect(headOf(following(null))).toBeNull();
    expect(headOf(walking(following("c")))).toBeNull();
  });

  it("counts a reader as holding too many only past the limit", () => {
    const walked = walking(following("c"));
    expect(holdsTooMany(withOlderPage(walked, { status: "ok", turns: range(0, HELD_TURNS_MAX), older: "c0" }))).toBe(false);
    expect(holdsTooMany(withOlderPage(walked, { status: "ok", turns: range(0, HELD_TURNS_MAX + 1), older: "c0" }))).toBe(true);
  });

  it("knows when nothing can be above what is on screen", () => {
    const walked = walking(following("c"));
    expect(reachesStart(following(null))).toBe(true);
    expect(reachesStart(following("c"))).toBe(false);
    expect(reachesStart(withOlderPage(walked, { status: "ok", turns: range(0, 1), older: null }))).toBe(true);
    // A walk that ended any other way did not get to the start.
    expect(reachesStart(withOlderPage(walked, { status: "too-large", turns: [], older: null }))).toBe(false);
    expect(reachesStart(withOlderFailed(walked))).toBe(false);
  });

  it("names how the walk ended", () => {
    const walked = walking(following("c"));
    expect(headOf(withOlderPage(walked, { status: "ok", turns: range(0, 1), older: null }))).toBe("start");
    expect(headOf(withOlderPage(walked, { status: "too-large", turns: [], older: null }))).toBe("tooLarge");
    expect(headOf(withOlderPage(walked, { status: "cleared", turns: [], older: null }))).toBe("cleared");
    expect(headOf(withOlderPage(walked, { status: "none", turns: [], older: "ignored" }))).toBe("none");
    // A read that failed is not the start of the conversation.
    expect(headOf(withOlderFailed(walked))).toBe("failed");
  });
});

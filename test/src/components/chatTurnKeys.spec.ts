import { describe, it, expect } from "vitest";
import { blockKey, keyedTurns, TURN_ID_TEXT_CHARS } from "../../../src/components/chatTurnKeys";
import type { TranscriptTurn } from "../../../common/transcriptView";
import { seededRandom } from "../../helpers/seededRandom";

const turn = (at: string | null, text: string): TranscriptTurn => ({ at, rows: [{ kind: "user", text }] });
const keysOf = (turns: TranscriptTurn[]) => keyedTurns(turns).map((keyed) => keyed.key);
const stamp = (i: number) => `2026-11-28T01:00:${String(i).padStart(2, "0")}.000Z`;

describe("keyedTurns", () => {
  it("keeps a turn's key when the page drops older turns and adds newer ones", () => {
    const seed = 3631;
    const random = seededRandom(seed);
    const CASES = 300;
    const prompts = ["go", "continue", "yes", "fix it", ""];
    const failures: string[] = [];
    Array.from({ length: CASES }).forEach((_, caseIndex) => {
      const size = 1 + random.below(8);
      // Distinct turns, as the host sends them: each opened by its own boundary record.
      const all = Array.from({ length: size + 4 }, (_, i) => turn(stamp(i), `${random.pick(prompts)}`));
      const dropped = random.below(size);
      const before = all.slice(0, size);
      const after = all.slice(dropped, size + random.below(4));
      const keyBefore = new Map(keyedTurns(before).map(({ key, turn: t }) => [t, key]));
      keyedTurns(after).forEach(({ key, turn: t }) => {
        const was = keyBefore.get(t);
        if (was !== undefined && was !== key) failures.push(`seed ${seed} case ${caseIndex}`);
      });
    });
    expect(failures).toEqual([]);
  });

  it("gives every turn on a page its own key, however alike they are", () => {
    expect(new Set(keysOf([turn(null, "go"), turn(null, "go"), turn(null, "go")])).size).toBe(3);
    // Text that looks like a separator does not make two different turns collide.
    expect(new Set(keysOf([turn("a\nb", "c"), turn("a", "b\nc")])).size).toBe(2);
    expect(new Set(keysOf([turn(null, "x"), turn("", "x")])).size).toBe(2);
  });

  it("tells apart turns that differ only in when they began, or only in what was said", () => {
    expect(keysOf([turn("t1", "go")])).not.toEqual(keysOf([turn("t2", "go")]));
    expect(keysOf([turn("t1", "go")])).not.toEqual(keysOf([turn("t1", "stop")]));
  });

  it("names a turn by the head of its prompt, so a clip past the head does not rename it", () => {
    const head = "x".repeat(TURN_ID_TEXT_CHARS);
    expect(keysOf([turn("t", `${head}full text`)])).toEqual(keysOf([turn("t", `${head}full…`)]));
    expect(keysOf([turn("t", `y${head}`)])).not.toEqual(keysOf([turn("t", `z${head}`)]));
  });

  it("keys an empty page, and turns with no rows", () => {
    expect(keyedTurns([])).toEqual([]);
    const bare: TranscriptTurn = { at: null, rows: [] };
    expect(new Set(keysOf([bare, bare])).size).toBe(2);
  });

  it("hands back each turn beside its key, in order", () => {
    const turns = [turn("t1", "a"), turn("t2", "b")];
    expect(keyedTurns(turns).map((k) => k.turn)).toEqual(turns);
  });
});

describe("blockKey", () => {
  it("is one key per turn and place, with no two pairs colliding", () => {
    const keys = ["a", "a1", "1"].flatMap((turnKey) => ["0", "1", "11"].map((id) => blockKey(turnKey, id)));
    expect(new Set(keys).size).toBe(keys.length);
    expect(blockKey("t", "2")).toBe(blockKey("t", "2"));
  });
});

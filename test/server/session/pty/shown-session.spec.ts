// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createShownSessionWatch, type Typed } from "../../../../server/session/pty/shown-session";

const [CELL, OTHER, THIRD] = ["cell", "other", "third"];
const CLIENT = 41;
const key = (at: number, ctrlCAt: number | null = null): Typed => ({ at, ctrlCAt });

let shown: string | null;
let answer: (clientPid: number) => Promise<string | null>;
let asked: number[];
let noted: [string, Typed][];
const watch = () =>
  createShownSessionWatch({
    shownBy: (clientPid) => {
      asked.push(clientPid);
      return answer(clientPid);
    },
    noteTyped: (session, typed) => noted.push([session, typed]),
    settleMs: 10,
  });
const settle = () => vi.advanceTimersByTimeAsync(10);

beforeEach(() => {
  vi.useFakeTimers();
  [shown, asked, noted] = [OTHER, [], []];
  answer = async () => shown;
});
afterEach(() => vi.useRealTimers());

describe("keys typed in a cell", () => {
  it("say nothing of another session while the cell shows its own", async () => {
    shown = CELL;
    const { typedIn } = watch();
    typedIn(CELL, CLIENT, key(1));
    await settle();
    typedIn(CELL, CLIENT, key(2));
    expect([asked, noted]).toEqual([[CLIENT], []]);
  });

  it("count for the session it was switched to: a burst once that is known, later ones at once", async () => {
    const { typedIn } = watch();
    typedIn(CELL, CLIENT, key(1, 1));
    typedIn(CELL, CLIENT, key(2));
    expect([asked, noted]).toEqual([[], []]);
    await settle();
    expect([asked, noted]).toEqual([[CLIENT], [[OTHER, key(2, 1)]]]);
    typedIn(CELL, CLIENT, key(3));
    expect(noted.slice(1)).toEqual([[OTHER, key(3)]]);
    await settle();
    expect(noted).toHaveLength(2);
  });

  it("count for the next session, and for none once it is back on its own", async () => {
    const { typedIn } = watch();
    typedIn(CELL, CLIENT, key(1));
    await settle();
    shown = THIRD;
    typedIn(CELL, CLIENT, key(2));
    await settle();
    expect(noted.slice(1)).toEqual([
      [OTHER, key(2)],
      [THIRD, key(2)],
    ]);
    shown = CELL;
    typedIn(CELL, CLIENT, key(3));
    await settle();
    noted = [];
    typedIn(CELL, CLIENT, key(4));
    await settle();
    expect(noted).toEqual([]);
  });

  it("placed once are not counted again after a switch", async () => {
    shown = CELL;
    const { typedIn } = watch();
    typedIn(CELL, CLIENT, key(1, 1));
    await settle();
    shown = OTHER;
    typedIn(CELL, CLIENT, key(2));
    await settle();
    expect(noted).toEqual([[OTHER, key(2)]]);
  });

  it("wait for an answer when tmux gives none, and are not lost", async () => {
    shown = null;
    const { typedIn } = watch();
    typedIn(CELL, CLIENT, key(1, 1));
    await settle();
    answer = () => Promise.reject(new Error("gone"));
    typedIn(CELL, CLIENT, key(2));
    await settle();
    expect(noted).toEqual([]);
    [shown, answer] = [OTHER, async () => shown];
    typedIn(CELL, CLIENT, key(3));
    await settle();
    expect(noted).toEqual([[OTHER, key(3, 1)]]);
  });

  it("are not placed by an answer that newer keys overtook", async () => {
    let reply: (session: string) => void = () => {};
    answer = () => new Promise((resolve) => (reply = resolve));
    const { typedIn } = watch();
    typedIn(CELL, CLIENT, key(1));
    await settle();
    const old = reply;
    typedIn(CELL, CLIENT, key(2));
    old(THIRD);
    await settle();
    reply(OTHER);
    await settle();
    expect(noted).toEqual([[OTHER, key(2)]]);
  });

  it("start over with a new client, and for a session that is gone", async () => {
    const { typedIn, forget } = watch();
    typedIn(CELL, CLIENT, key(1));
    await settle();
    noted = [];
    shown = CELL;
    typedIn(CELL, CLIENT + 1, key(2));
    await settle();
    expect([asked, noted]).toEqual([[CLIENT, CLIENT + 1], []]);
    typedIn(CELL, CLIENT, key(3));
    forget(CELL);
    await settle();
    expect(asked).toHaveLength(2);
  });
});

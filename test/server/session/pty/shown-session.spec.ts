// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createShownSessionWatch } from "../../../../server/session/pty/shown-session";

const [CELL, OTHER, THIRD] = ["cell", "other", "third"];
const CLIENT = 41;
const [SETTLE, MAX_WAIT] = [10, 40];

let shown: string | null;
let answer: (clientPid: number) => Promise<string | null>;
let asked: number[];
let typed: [string, number][];
let ctrlC: [string, number][];
const watch = () => {
  const { typedIn, forget } = createShownSessionWatch({
    shownBy: (clientPid) => {
      asked.push(clientPid);
      return answer(clientPid);
    },
    noteTyped: (session, at) => typed.push([session, at]),
    noteCtrlC: (session, at) => ctrlC.push([session, at]),
    settleMs: SETTLE,
    maxWaitMs: MAX_WAIT,
  });
  const type = (at: number, isCtrlC = false, client = CLIENT) => typedIn(CELL, client, { at, isCtrlC });
  return { type, forget };
};
const pass = (ms = SETTLE) => vi.advanceTimersByTimeAsync(ms);
/** Answers held back until the test gives them. */
const held = (): ((session: string | null) => Promise<void>) => {
  const replies: ((session: string | null) => void)[] = [];
  answer = () => new Promise((resolve) => replies.push(resolve));
  return async (session) => {
    replies.shift()?.(session);
    await pass(0);
  };
};

beforeEach(() => {
  vi.useFakeTimers();
  [shown, asked, typed, ctrlC] = [OTHER, [], [], []];
  answer = async () => shown;
});
afterEach(() => vi.useRealTimers());

describe("keys typed in a cell", () => {
  it("say nothing of another session while the cell shows its own", async () => {
    shown = CELL;
    const { type } = watch();
    type(1, true);
    await pass();
    type(2, true);
    await pass();
    expect([asked, typed, ctrlC]).toEqual([[CLIENT, CLIENT], [], []]);
  });

  it("count for the session it was switched to: a burst once that is known, later ones at once", async () => {
    const { type } = watch();
    type(1);
    type(2);
    expect([asked, typed]).toEqual([[], []]);
    await pass();
    expect([asked, typed]).toEqual([[CLIENT], [[OTHER, 2]]]);
    type(3);
    expect(typed.slice(1)).toEqual([[OTHER, 3]]);
    await pass();
    expect([asked.length, typed.length]).toEqual([2, 2]);
  });

  it("count for the next session, and for none once it is back on its own", async () => {
    const { type } = watch();
    type(1);
    await pass();
    shown = THIRD;
    type(2);
    await pass();
    expect(typed.slice(1)).toEqual([
      [OTHER, 2],
      [THIRD, 2],
    ]);
    shown = CELL;
    type(3);
    await pass();
    typed = [];
    type(4);
    await pass();
    expect(typed).toEqual([]);
  });

  it("are asked about while the typing goes on without a pause", async () => {
    const { type } = watch();
    for (let at = 0; at < MAX_WAIT; at += SETTLE - 1) {
      type(at);
      await pass(SETTLE - 1);
    }
    expect([asked, typed]).toEqual([[CLIENT], [[OTHER, 36]]]);
  });

  it("are asked about once at a time, and those typed meanwhile after it", async () => {
    const reply = held();
    const { type } = watch();
    type(1);
    await pass();
    type(2);
    await pass(MAX_WAIT);
    expect(asked).toHaveLength(1);
    await reply(OTHER);
    expect(typed).toEqual([[OTHER, 1]]);
    await pass();
    await reply(CELL);
    expect([asked.length, typed]).toEqual([2, [[OTHER, 1]]]);
  });

  it.each([
    ["does not say", () => Promise.resolve(null)],
    ["fails", () => Promise.reject(new Error("gone"))],
  ])("count for no session last known once tmux %s, and are asked about again", async (_how, silent) => {
    const { type } = watch();
    type(1);
    await pass();
    answer = silent;
    type(2);
    await pass();
    typed = [];
    answer = async () => shown;
    type(3);
    expect(typed).toEqual([]);
    await pass();
    expect(typed).toEqual([[OTHER, 3]]);
  });

  it("start over with a new client", async () => {
    const { type } = watch();
    type(1);
    await pass();
    typed = [];
    type(2, true);
    shown = CELL;
    type(3, false, CLIENT + 1);
    await pass();
    expect([asked, typed, ctrlC]).toEqual([[CLIENT, CLIENT + 1], [[OTHER, 2]], []]);
  });

  it("are not asked about for a cell that is gone, before the question or during it", async () => {
    const { type, forget } = watch();
    type(1);
    forget(CELL);
    await pass();
    expect(asked).toEqual([]);
    const reply = held();
    type(2);
    await pass();
    type(3);
    forget(CELL);
    await reply(OTHER);
    await pass(MAX_WAIT);
    expect(asked).toHaveLength(1);
    typed = [];
    type(4);
    expect(typed).toEqual([]);
  });
});

describe("a Ctrl-C typed in a cell", () => {
  it("counts for another session only when the client showed it before the key and after", async () => {
    const { type } = watch();
    type(1, true);
    await pass();
    expect(ctrlC).toEqual([]);
    type(2, true);
    type(3);
    expect(ctrlC).toEqual([]);
    await pass();
    expect(ctrlC).toEqual([[OTHER, 2]]);
    type(4);
    await pass();
    expect(ctrlC).toHaveLength(1);
  });

  it.each([[CELL], [THIRD], [null]])("counts for none when the client has moved on to %s", async (next) => {
    const { type } = watch();
    type(1);
    await pass();
    shown = next;
    type(2, true);
    await pass();
    expect(ctrlC).toEqual([]);
  });

  it("counts for none when the cell has got a new client since", async () => {
    const { type } = watch();
    type(1);
    await pass();
    type(2, true);
    type(3, false, CLIENT + 1);
    await pass();
    expect([typed.at(-1), ctrlC]).toEqual([[OTHER, 3], []]);
  });

  it("goes by what was known when it was typed, not when tmux was asked", async () => {
    const reply = held();
    const { type } = watch();
    type(1);
    await pass();
    type(2, true);
    await reply(OTHER);
    await pass();
    await reply(OTHER);
    expect([typed.at(-1), ctrlC]).toEqual([[OTHER, 2], []]);
  });
});

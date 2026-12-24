// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createShownSessionWatch } from "../../../../server/session/pty/shown-session";

const [CELL, OTHER, THIRD] = ["cell", "other", "third"];
const CLIENT = 41;
const [SETTLE, MAX_WAIT] = [10, 40];
const started = 1_000_000;

let shown: string | null;
let answer: (clientPid: number) => Promise<string | null>;
let asked: number[];
let typed: [string, number][];
let reached: [string, number][];
const watch = () => {
  const { typedIn, forget } = createShownSessionWatch({
    shownBy: (clientPid) => {
      asked.push(clientPid);
      return answer(clientPid);
    },
    noteTyped: (session, { at }) => typed.push([session, at - started]),
    noteReached: (session, { at }) => reached.push([session, at - started]),
    settleMs: SETTLE,
    maxWaitMs: MAX_WAIT,
  });
  const type = (at: number, client = CLIENT, cell = CELL) => typedIn(cell, client, { at: started + at });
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
  vi.setSystemTime(started);
  [shown, asked, typed, reached] = [OTHER, [], [], []];
  answer = async () => shown;
});
afterEach(() => vi.useRealTimers());

describe("keys typed in a cell", () => {
  it("say nothing of another session while the cell shows its own", async () => {
    shown = CELL;
    const { type } = watch();
    type(1);
    await pass();
    type(2);
    await pass();
    expect([asked, typed]).toEqual([[CLIENT, CLIENT], []]);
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
    await reply(THIRD);
    expect([asked.length, typed]).toEqual([
      2,
      [
        [OTHER, 1],
        [THIRD, 2],
      ],
    ]);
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
    type(2);
    shown = CELL;
    type(3, CLIENT + 1);
    await pass();
    expect([asked, typed]).toEqual([[CLIENT, CLIENT + 1], [[OTHER, 2]]]);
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

  it("typed while tmux is asked wait no longer than others", async () => {
    const reply = held();
    const { type } = watch();
    type(0);
    await pass();
    for (let at = SETTLE; at < SETTLE + MAX_WAIT - 1; at += 1) {
      type(at);
      await pass(1);
    }
    await reply(OTHER);
    expect(asked).toHaveLength(1);
    await pass(1);
    expect(asked).toHaveLength(2);
  });

  it("are asked about soon when the clock was set back meanwhile", async () => {
    const reply = held();
    const { type } = watch();
    type(0);
    await pass();
    type(SETTLE);
    vi.setSystemTime(started - 100_000);
    await reply(OTHER);
    await pass();
    expect(asked).toHaveLength(2);
  });

  it("count no more for a session that is gone, known or named by tmux just before", async () => {
    const { type, forget } = watch();
    type(1);
    await pass();
    typed = [];
    forget(OTHER);
    const reply = held();
    type(2);
    await pass();
    forget(OTHER);
    await reply(OTHER);
    type(3);
    expect(typed).toEqual([]);
    await pass();
    await reply(OTHER);
    expect(typed).toEqual([[OTHER, 3]]);
    type(4, CLIENT, THIRD);
    await pass();
    [THIRD, OTHER].forEach(forget);
    typed = [];
    await reply(OTHER);
    expect(typed).toEqual([]);
  });

  it("count no more for a session that ended while two cells asked, whichever is answered first", async () => {
    const replies: ((session: string) => void)[] = [];
    answer = () => new Promise((resolve) => replies.push(resolve));
    const { type, forget } = watch();
    type(1);
    type(1, CLIENT + 1, THIRD);
    await pass();
    forget(OTHER);
    replies.reverse().forEach((reply) => reply(OTHER));
    await pass(0);
    type(2);
    type(2, CLIENT + 1, THIRD);
    expect([asked.length, typed]).toEqual([2, []]);
  });

  it("have reached a session only once tmux says so, also one that was known", async () => {
    const reply = held();
    const { type } = watch();
    type(1);
    await pass();
    expect(reached).toEqual([]);
    await reply(OTHER);
    type(2);
    await pass();
    expect([typed, reached]).toEqual([
      [
        [OTHER, 1],
        [OTHER, 2],
      ],
      [[OTHER, 1]],
    ]);
    await reply(OTHER);
    type(3);
    await pass();
    await reply(CELL);
    expect([typed.length, reached]).toEqual([
      3,
      [
        [OTHER, 1],
        [OTHER, 2],
      ],
    ]);
  });
});

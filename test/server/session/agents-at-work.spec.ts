// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHeldSessions, type HeldSessions } from "../../../server/session/agents-at-work.js";

type Answer = readonly string[] | null;
let answers: Array<(held: Answer) => void>;
const asked = (): Promise<Answer> => new Promise((resolve) => answers.push(resolve));

type Client = { recordsExit?: boolean; reattached?: boolean };
let clients: Map<string, Client>;
let clock_ms: number;
let tellsAgents = true;
const heldNow = (): HeldSessions => createHeldSessions({ list: asked, tellsAgents: () => tellsAgents, clients: () => clients, now: () => clock_ms });

beforeEach(() => {
  tellsAgents = true;
  answers = [];
  [clients, clock_ms] = [new Map(), 0];
});

it("goes by the newest look, in whatever order they answer", async () => {
  const held = heldNow();
  const [first, second] = [held.look(), held.look()];
  answers[1]?.(["new"]);
  await second;
  answers[0]?.(["old"]);
  expect(await first).toBe(true);
  expect([held.has("new"), held.has("old")]).toEqual([true, false]);
});

it("keeps what it knew when tmux does not answer, and says so", async () => {
  const held = heldNow();
  const first = held.look();
  answers[0]?.(["s"]);
  await first;
  const second = held.look();
  answers[1]?.(null);
  expect([await second, held.has("s")]).toEqual([false, true]);
});

it("is current while the newest look was answered, and not for a late silence of one before", async () => {
  const held = heldNow();
  const [first, second] = [held.look(), held.look()];
  expect(held.isCurrent()).toBe(false);
  answers[1]?.(["s"]);
  await second;
  answers[0]?.(null);
  await first;
  expect(held.isCurrent()).toBe(true);
  const third = held.look();
  answers[2]?.(null);
  await third;
  expect(held.isCurrent()).toBe(false);
});

it("is not current for a late answer to a look before one that was not answered", async () => {
  const held = heldNow();
  const [first, second] = [held.look(), held.look()];
  answers[1]?.(null);
  expect(await second).toBe(false);
  answers[0]?.(["s"]);
  expect([await first, held.isCurrent(), held.has("s")]).toEqual([false, false, true]);
  const third = held.look();
  answers[2]?.(["s"]);
  expect([await third, held.isCurrent()]).toEqual([true, true]);
});

it.each<[string, Answer, Answer, boolean]>([
  ["its own answer has it", ["s"], null, true],
  ["its own answer has it no more, whatever a look before said", [], ["s"], false],
  ["tmux does not answer it, whatever a look before said", null, ["s"], false],
])("sees an agent when %s", async (_what, own, before, isSeen) => {
  const held = heldNow();
  const first = held.look();
  answers[0]?.(before);
  await first;
  const seeing = held.isSeen("s");
  answers[1]?.(own);
  expect(await seeing).toBe(isSeen);
});

it("sees no agent where only its session is named", async () => {
  tellsAgents = false;
  const held = heldNow();
  const seeing = held.isSeen("s");
  answers[0]?.(["s"]);
  expect([await seeing, held.hasPane("s")]).toEqual([false, true]);
});

it.each<[string, Answer, Answer, boolean]>([
  ["its own next answer, once it is overtaken", ["s"], ["s"], true],
  ["no answer of another look, which may be of before the agent ended", ["s"], [], false],
])("goes by %s, to see an agent", async (_what, other, next, isSeen) => {
  const held = heldNow();
  const seeing = held.isSeen("s");
  const overtaking = held.look();
  answers[1]?.(other);
  await overtaking;
  answers[0]?.([]);
  await vi.waitFor(() => expect(answers).toHaveLength(3));
  answers[2]?.(next);
  expect(await seeing).toBe(isSeen);
});

it("sees no agent when each look for it is overtaken, and does not go on for ever", async () => {
  const held = heldNow();
  const seeing = held.isSeen("s");
  for (const own of [0, 2, 4]) {
    await vi.waitFor(() => expect(answers).toHaveLength(own + 1));
    const overtaking = held.look();
    answers[own + 1]?.(["s"]);
    await overtaking;
    answers[own]?.(["s"]);
  }
  expect(await seeing).toBe(false);
  expect(answers).toHaveLength(6);
});

it("sees no agent when tmux fails to answer a look that was overtaken", async () => {
  const held = heldNow();
  const unanswered = held.isSeen("s");
  const overtaking = held.look();
  answers[1]?.(["s"]);
  await overtaking;
  answers[0]?.(null);
  expect(await unanswered).toBe(false);
});

it("knows what runs from the first answer on, not from the first question", async () => {
  const held = heldNow();
  const isKnownAfter = async (answer: Answer): Promise<boolean[]> => {
    const look = held.look();
    const before = held.isKnown();
    answers.at(-1)?.(answer);
    await look;
    return [before, held.isKnown()];
  };
  expect(await isKnownAfter(null)).toEqual([false, false]);
  expect(await isKnownAfter([])).toEqual([false, true]);
  expect(await isKnownAfter(null)).toEqual([true, true]);
});

it("keeps one that was noted since a look was asked for, until a later one says it is gone", async () => {
  const held = heldNow();
  const before = held.look();
  held.note("s");
  answers[0]?.([]);
  await before;
  expect(held.has("s")).toBe(true);
  const after = held.look();
  answers[1]?.([]);
  await after;
  expect(held.has("s")).toBe(false);
});

describe("a terminal here whose agent has ended", () => {
  const MINUTE_MS = 60_000;
  /** What a look says after a minute more. */
  const lookAfterAMinute = async (held: HeldSessions, listed: Answer): Promise<void> => {
    clock_ms += MINUTE_MS;
    const looking = held.look();
    answers.at(-1)?.(listed);
    await looking;
  };

  it("is told from one that has only just started, and from one that tmux said nothing of", async () => {
    const [held, client] = [heldNow(), { recordsExit: true }];
    clients.set("s", client);
    await lookAfterAMinute(held, []);
    expect(held.isAgentOver("s", client)).toBe(false);
    await lookAfterAMinute(held, null);
    expect(held.isAgentOver("s", client)).toBe(false);
    await lookAfterAMinute(held, []);
    expect(held.isAgentOver("s", client)).toBe(true);
    await lookAfterAMinute(held, ["s"]);
    expect(held.isAgentOver("s", client)).toBe(false);
  });

  it.each<[string, Client, boolean, boolean]>([
    ["started without the recorder", {}, true, false],
    ["attached to and never seen", { recordsExit: true, reattached: true }, false, false],
    ["attached to and seen", { recordsExit: true, reattached: true }, true, true],
  ])("is seen for an agent %s: only where its pane can be known", async (_what, client, isSeen, isOver) => {
    const held = heldNow();
    clients.set("s", client);
    if (isSeen) await lookAfterAMinute(held, ["s"]);
    await lookAfterAMinute(held, []);
    await lookAfterAMinute(held, []);
    expect(held.isAgentOver("s", client)).toBe(isOver);
  });

  it("is seen at once in a terminal that took the place of one that had its pane looked at", async () => {
    const [held, client] = [heldNow(), { recordsExit: true, reattached: true }];
    clients.set("s", { recordsExit: true, reattached: true });
    await lookAfterAMinute(held, ["s"]);
    clients.set("s", client);
    await lookAfterAMinute(held, []);
    expect(held.isAgentOver("s", client)).toBe(true);
  });

  it("is seen at once for one attached to whose agent is known to have been recorded, until its pane is there", async () => {
    const [held, client] = [heldNow(), { recordsExit: true, reattached: true }];
    clients.set("s", client);
    held.noteRecorded("another");
    await lookAfterAMinute(held, []);
    expect(held.isAgentOver("s", client)).toBe(false);
    held.noteRecorded("s");
    expect(held.isAgentOver("s", client)).toBe(true);
    await lookAfterAMinute(held, ["s"]);
    expect(held.isAgentOver("s", client)).toBe(false);
  });
});

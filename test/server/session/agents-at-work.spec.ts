// @vitest-environment node
import { beforeEach, expect, it } from "vitest";
import { createHeldSessions } from "../../../server/session/agents-at-work.js";

type Answer = readonly string[] | null;
let answers: Array<(held: Answer) => void>;
const asked = (): Promise<Answer> => new Promise((resolve) => answers.push(resolve));

beforeEach(() => {
  answers = [];
});

it("goes by the newest look, in whatever order they answer", async () => {
  const held = createHeldSessions(asked);
  const [first, second] = [held.look(), held.look()];
  answers[1]?.(["new"]);
  await second;
  answers[0]?.(["old"]);
  expect(await first).toBe(true);
  expect([held.has("new"), held.has("old")]).toEqual([true, false]);
});

it("keeps what it knew when tmux does not answer, and says so", async () => {
  const held = createHeldSessions(asked);
  const first = held.look();
  answers[0]?.(["s"]);
  await first;
  const second = held.look();
  answers[1]?.(null);
  expect([await second, held.has("s")]).toEqual([false, true]);
});

it("keeps one that was noted since a look was asked for, until a later one says it is gone", async () => {
  const held = createHeldSessions(asked);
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

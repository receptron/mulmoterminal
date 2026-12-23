// @vitest-environment node
import { expect, it, vi } from "vitest";
import { createQuestionForgetter } from "../../../../server/session/asked/forget-question.js";

const S = "s1";
const forgottenWhen = async (held: () => Promise<readonly string[] | null>, attached = false): Promise<string[]> => {
  const forgotten: string[] = [];
  const forgetter = createQuestionForgetter({
    forget: async (session) => void forgotten.push(session),
    heldSessionIds: held,
    isAttached: () => attached,
  });
  forgetter.forget(S);
  await forgetter.idle();
  return forgotten;
};

it("drops the question of a session that tmux answers without", async () => {
  expect(await forgottenWhen(async () => ["other"])).toEqual([S]);
});

it("keeps it while tmux holds the session or does not say, and when a new terminal has the session", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const failed = async () => {
    throw new Error("no tmux");
  };
  expect(await forgottenWhen(async () => [S])).toEqual([]);
  expect(await forgottenWhen(async () => null)).toEqual([]);
  expect(await forgottenWhen(failed)).toEqual([]);
  expect(await forgottenWhen(async () => [], true)).toEqual([]);
});

it.each([
  [false, true, []],
  [true, false, [S]],
])("goes by whether a terminal is attached once tmux has answered: %s, then %s", async (before, after, expected) => {
  let attached = before;
  const forgotten: string[] = [];
  const forgetter = createQuestionForgetter({
    forget: async (session) => void forgotten.push(session),
    heldSessionIds: async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      attached = after;
      return [];
    },
    isAttached: () => attached,
  });
  forgetter.forget(S);
  await forgetter.idle();
  expect(forgotten).toEqual(expected);
});

it("is idle once every one asked for is done, a slow first one included", async () => {
  const answers: (() => void)[] = [];
  const slow = new Promise<readonly string[]>((resolve) => answers.push(() => resolve([])));
  const done: string[] = [];
  const forgetter = createQuestionForgetter({
    forget: async (session) => void done.push(session),
    heldSessionIds: vi.fn().mockReturnValueOnce(slow).mockResolvedValue([]),
    isAttached: () => false,
  });
  forgetter.forget("slow");
  forgetter.forget("quick");
  const idle = forgetter.idle().then(() => done.push("idle"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(done).toEqual(["quick"]);
  answers.forEach((answer) => answer());
  await idle;
  expect(done).toEqual(["quick", "slow", "idle"]);
});

it("goes by which sessions are recorded as closed once it knows which have a question", async () => {
  const closed = new Set(["a"]);
  const forgotten: string[] = [];
  const forgetter = createQuestionForgetter({
    forget: async (session) => void forgotten.push(session),
    heldSessionIds: async () => [],
    isAttached: () => false,
  });
  const sessions = async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    closed.delete("a");
    closed.add("b");
    return ["a", "b"];
  };
  await forgetter.forgetClosed(sessions, (session) => closed.has(session));
  await forgetter.idle();
  expect(forgotten).toEqual(["b"]);
});

it("looks again, at the start, at the sessions recorded as closed, and drops only what tmux answers without", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const forgotten: string[] = [];
  const forgetter = createQuestionForgetter({
    forget: async (session) => void forgotten.push(session),
    heldSessionIds: async () => ["closed-but-lives"],
    isAttached: () => false,
  });
  const sessions = async () => ["closed", "closed-but-lives", "open"];
  await forgetter.forgetClosed(sessions, (session) => session !== "open");
  await forgetter.idle();
  expect(forgotten).toEqual(["closed"]);
  await expect(
    forgetter.forgetClosed(
      () => Promise.reject(new Error("busy")),
      () => true,
    ),
  ).resolves.toBeUndefined();
});

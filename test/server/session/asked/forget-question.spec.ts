// @vitest-environment node
import { expect, it, vi } from "vitest";
import type { AskedQuestion } from "../../../../common/askUser.js";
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

it("looks again, at the start, at the sessions recorded as closed, and drops only what tmux answers without", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const forgotten: string[] = [];
  const forgetter = createQuestionForgetter({
    forget: async (session) => void forgotten.push(session),
    heldSessionIds: async () => ["closed-but-lives"],
    isAttached: () => false,
  });
  const asked = (session: string): AskedQuestion => ({
    session,
    id: session,
    decision: "Which?",
    background: "…",
    options: [],
    recommended: 0,
    reason: "",
    figure: null,
    askedAtMs: 1,
    status: "open",
    attempts: 0,
  });
  const questions = async () => ["closed", "closed-but-lives", "open"].map(asked);
  await forgetter.forgetClosed(questions, (session) => session !== "open");
  await forgetter.idle();
  expect(forgotten).toEqual(["closed"]);
  await expect(
    forgetter.forgetClosed(
      () => Promise.reject(new Error("busy")),
      () => true,
    ),
  ).resolves.toBeUndefined();
});

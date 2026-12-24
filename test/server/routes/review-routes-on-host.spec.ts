// @vitest-environment node
// What the review loop and the issue sessions are given of this server (#4308): which sessions run, and where work is cut.
import type { Express } from "express";
import { beforeEach, expect, it, vi } from "vitest";
import { takeScratchHome } from "../../support/scratchHome.js";

type Given = Record<string, (session: string) => unknown> & { ask?: Given };
const given = vi.hoisted(() => ({ loops: {} as object, issues: {} as object }));
vi.mock("../../../server/routes/review-loop-routes.js", () => ({ mountReviewLoopRoutes: (_app: unknown, deps: object) => (given.loops = deps) }));
vi.mock("../../../server/routes/issue-sessions-on-host.js", () => ({ mountIssueSessions: (_app: unknown, deps: object) => (given.issues = deps) }));
vi.mock("../../../server/git/clone-to-work-in.js", () => ({ cloneToWorkIn: () => async () => "checked" }));

const scratch = takeScratchHome("mt-review-host-");
const { mountReviewRoutes } = await import("../../../server/routes/app-routes.js");
const { noteClientLost } = await import("../../../server/session/agents-at-work.js");
const { ptys } = await import("../../../server/session/registry.js");
scratch.release();

const app = { get: () => undefined, post: () => undefined } as unknown as Express;
beforeEach(() => {
  ptys.clear();
  mountReviewRoutes(app, {} as never);
});

it("goes by what tmux holds too, for authors, reviewers and those a line is typed to", () => {
  // It has lost its terminal here, and tmux has it still.
  ptys.set("held", { agent: "claude" } as never);
  noteClientLost("held");
  ptys.delete("held");
  ptys.set("here", { agent: "codex" } as never);
  const [loops, issues] = [given.loops, given.issues] as [Given, Given];
  const asked = (ask: ((session: string) => unknown) | undefined): unknown[] => ["held", "here", "gone"].map((session) => ask?.(session));
  expect(asked(loops.isRunning)).toEqual([true, true, false]);
  expect(asked(loops.runsUnopened)).toEqual([true, false, false]);
  expect(asked(issues.ask?.runsUnopened)).toEqual([true, false, false]);
  expect(asked(loops.agentOf)).toEqual(["claude", "codex", undefined]);
});

it("cuts an implementer's work only in a clone that was checked", async () => {
  expect(await (given.issues as Given).cloneOf?.("o/r")).toBe("checked");
});

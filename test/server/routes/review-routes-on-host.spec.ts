// @vitest-environment node
// What the review loop and the issue sessions are given of this server (#4308): which sessions run, and where work is cut.
import { mkdirSync, writeFileSync } from "node:fs";
import type { Express } from "express";
import { beforeEach, expect, it, vi } from "vitest";
import { takeScratchHome } from "../../support/scratchHome.js";

const AUTHOR = "1c8e3d2f-2222-4333-8444-a55566667777";
type Given = Record<string, (session: string) => unknown> & { ask?: Given };
const held = vi.hoisted(() => ({ now: null as string[] | null }));
const given = vi.hoisted(() => ({
  loops: {} as object,
  issues: {} as object,
  workspaces: {} as object,
  settling: false,
  resume: vi.fn(async () => undefined),
  start: vi.fn(),
  startReleases: vi.fn(),
  openedAnew: vi.fn(),
}));
vi.mock("../../../server/routes/review-loop-routes.js", () => ({
  mountReviewLoopRoutes: (_app: unknown, deps: object) => {
    given.loops = deps;
    return { resume: given.resume, isSettling: () => given.settling, openedAnew: given.openedAnew };
  },
}));
vi.mock("../../../server/routes/issue-sessions-on-host.js", () => ({
  mountIssueSessions: (_app: unknown, deps: object) => {
    given.issues = deps;
    return { start: given.start, queue: { items: async () => [] } };
  },
}));
vi.mock("../../../server/release/release-on-host.js", () => ({ releasesOnHost: () => given.startReleases }));
vi.mock("../../../server/routes/review-workspaces.js", () => ({ reviewWorkspaces: (deps: object) => (given.workspaces = deps) }));
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxHeldIfInstalled: async () => held.now,
}));
vi.mock("../../../server/infra/process/tmux-routes.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  // As when tmux gave no answer: it says that the session has ended.
  endTmuxSession: () => ({ ended: true }),
}));
vi.mock("../../../server/git/clone-to-work-in.js", () => ({ cloneToWorkIn: () => async () => "checked" }));

const scratch = takeScratchHome("mt-review-host-");
const { mountReviewRoutes } = await import("../../../server/routes/app-routes.js");
const { noteClientLost } = await import("../../../server/session/agents-at-work.js");
const { requireNoAgentIn } = await import("../../../server/session/credentials/worktree-session-limit.js");
const { registerPty } = await import("../../../server/session/pty/pty-register.js");
const { markUnplacedSession, ptys, unplacedSessionRows } = await import("../../../server/session/registry.js");
const { publishUnplacedOn } = await import("../../../server/session/unplaced-announce.js");
const { MULMOTERMINAL_HOME, BIND_HOST, PORT } = await import("../../../server/config/env.js");
const { perServerFile } = await import("../../../server/infra/fs/saved-map.js");
scratch.release();

const app = { get: () => undefined, post: () => undefined } as unknown as Express;
const noteReport = vi.fn();
beforeEach(() => {
  ptys.clear();
  noteReport.mockClear();
  mountReviewRoutes(app, { noteReport } as never);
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

it("tells the reviews and the quiet watch which sessions are opened anew", () => {
  registerPty("attached", { agent: "codex", reattached: true } as never);
  registerPty("anew", { agent: "codex", reattached: false } as never);
  expect(given.openedAnew.mock.calls).toEqual([["anew"]]);
  expect(noteReport.mock.calls).toEqual([["anew"]]);
});

it("tells the issue queue while the reviews of before are being taken up", () => {
  const { areReviewsSettling } = given.issues as Given;
  expect(areReviewsSettling?.("")).toBe(false);
  given.settling = true;
  expect(areReviewsSettling?.("")).toBe(true);
  given.settling = false;
});

it("goes on with the reviews of before once the server has its address, and with the issues after them, whatever came of that", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const resumed: { fail?: (reason: Error) => void } = {};
  markUnplacedSession("0b7d2c1e-1111-4222-8333-944455556666", "codex");
  const announced: string[] = [];
  publishUnplacedOn((_channel, { sessionId }) => announced.push(sessionId));
  given.resume.mockReturnValueOnce(new Promise((_resolve, reject) => (resumed.fail = reject)));
  const { start } = mountReviewRoutes(app, { noteReport } as never);
  mkdirSync(MULMOTERMINAL_HOME, { recursive: true });
  const saved = {
    repo: "o/r",
    pr: 7,
    author: AUTHOR,
    reviewer: "0b7d2c1e-1111-4222-8333-944455556666",
    workspace: "/w",
    rounds: [],
    running: false,
    launches: 1,
  };
  writeFileSync(perServerFile(MULMOTERMINAL_HOME, "review-loops", BIND_HOST, PORT), JSON.stringify([saved]));
  expect(given.resume).not.toHaveBeenCalled();
  start();
  expect(given.resume).toHaveBeenCalledTimes(1);
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(given.start).not.toHaveBeenCalled();
  expect(given.startReleases).not.toHaveBeenCalled();
  expect([unplacedSessionRows(), announced]).toEqual([[], []]);
  resumed.fail?.(new Error("no"));
  await vi.waitFor(() => expect(given.start).toHaveBeenCalledTimes(1));
  expect(given.startReleases).toHaveBeenCalledTimes(1);
  expect(unplacedSessionRows()).toHaveLength(1);
  expect(announced).toHaveLength(1);
  publishUnplacedOn(null);
  expect(error).toHaveBeenCalledTimes(1);
});

it("takes a reviewer for closed only when it is certain to be gone", async () => {
  const { close } = given.loops as Given;
  expect(await close?.("s")).toBe(false);
  held.now = ["s"];
  expect(await close?.("s")).toBe(false);
  held.now = [];
  expect(await close?.("s")).toBe(true);
});

it("puts a reviewer only where nobody works", () => {
  expect((given.workspaces as Given).requireNoAgentIn).toBe(requireNoAgentIn);
});

it("cuts an implementer's work only in a clone that was checked", async () => {
  expect(await (given.issues as Given).cloneOf?.("o/r")).toBe("checked");
});

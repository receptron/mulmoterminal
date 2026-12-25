// @vitest-environment node
// What a restarted server knows of the reviews of the one before (#4308), from its own files and from tmux.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import type { ReviewLoop } from "../../../server/routes/reviewLoop.js";
import { takeScratchHome } from "../../support/scratchHome.js";

const tmux = vi.hoisted(() => ({ held: null as string[] | null }));
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({ ...(await importOriginal<object>()), tmuxAgentsHeld: async () => tmux.held }));

const scratch = takeScratchHome("mt-review-kept-");
const { reviewLoopsOnHost } = await import("../../../server/routes/review-loops-on-host.js");
const { agentAtWorkOnHost, runsUnopenedOnHost } = await import("../../../server/session/agents-at-work.js");
const { whenSessionStatePersisted } = await import("../../../server/session/reaping/persist-drain.js");
const { ptys } = await import("../../../server/session/registry.js");
const { MULMOTERMINAL_HOME } = await import("../../../server/config/env.js");
scratch.release();

const loop: ReviewLoop = {
  repo: "owner/repo",
  pr: 7,
  author: "0b7d2c1e-1111-4222-8333-944455556666",
  reviewer: "1c8e3d2f-2222-4333-8444-a55566667777",
  workspace: "/review/7",
  clone: "/src/repo",
  agent: "codex",
  rounds: [],
  running: false,
  launches: 1,
};

beforeEach(() => ptys.clear());

it("is not settled before tmux has answered", async () => {
  const { isSettled } = reviewLoopsOnHost();
  expect(await isSettled()).toBe(false);
  tmux.held = [loop.reviewer];
  expect(await isSettled()).toBe(true);
  // Known once, it is not asked for again at each request.
  tmux.held = null;
  expect(await isSettled()).toBe(true);
});

it("knows the agent of a reviewer that runs on with no terminal here, and of none that ended", () => {
  const { adoptReviewer } = reviewLoopsOnHost();
  expect(runsUnopenedOnHost(loop.reviewer)).toBe(true);
  expect(agentAtWorkOnHost(loop.reviewer)).toBeUndefined();
  adoptReviewer(loop);
  expect(agentAtWorkOnHost(loop.reviewer)).toBe("codex");
  adoptReviewer({ ...loop, reviewer: loop.author });
  expect(agentAtWorkOnHost(loop.author)).toBeUndefined();
});

it("writes what is under way to a file of this server's own by the time it exits, and finds it there again", async () => {
  const before = reviewLoopsOnHost();
  before.loops.set("owner/repo#7", loop);
  before.saveLoops();
  await whenSessionStatePersisted();
  const [name = ""] = readdirSync(MULMOTERMINAL_HOME).filter((file) => file.startsWith("review-loops-"));
  expect(JSON.parse(readFileSync(path.join(MULMOTERMINAL_HOME, name), "utf8"))).toEqual([loop]);
  expect(await reviewLoopsOnHost().restoreLoops()).toEqual([loop]);
});

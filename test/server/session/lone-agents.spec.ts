// @vitest-environment node
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { canonicalPath } from "../../../server/infra/fs/canonical-path.js";
import { takeScratchHome } from "../../support/scratchHome.js";

vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxAgentsHeld: async () => [],
  tmuxHasSessionAsync: async () => false,
}));

let scratch: ReturnType<typeof takeScratchHome>;
beforeEach(() => {
  scratch = takeScratchHome("mt-lone-");
});
afterEach(() => {
  vi.restoreAllMocks();
  scratch.release();
});

/** A server that starts now on that home. */
async function server() {
  vi.resetModules();
  const { MULMOTERMINAL_HOME } = await import("../../../server/config/env.js");
  const lone = await import("../../../server/session/lone-agents.js");
  mkdirSync(MULMOTERMINAL_HOME, { recursive: true });
  lone.keepLoneAgents();
  const fileOf = (): string => path.join(MULMOTERMINAL_HOME, readdirSync(MULMOTERMINAL_HOME).find((name) => name.startsWith("lone-agents")) ?? "none");
  return { ...lone, fileOf };
}

it("knows those of the server before it at once, and is on disk before the agent is started", async () => {
  const first = await server();
  await first.noteLoneAgent("own", "/wt/7");
  expect(JSON.parse(readFileSync(first.fileOf(), "utf8"))).toEqual([{ session: "own", dir: canonicalPath("/wt/7") }]);
  const second = await server();
  expect(second.loneAgentsIn("/wt/7", "old")).toEqual(["own"]);
  expect([second.loneAgentsIn("/wt/7", "own"), second.loneAgentsIn("/wt/8", "old"), second.loneAgentsIn("/wt/7/server", "old")]).toEqual([[], [], []]);
  await second.noteLoneAgent("next", "/wt/7");
  expect((await server()).loneAgentsIn("/wt/7", "old")).toEqual(["own", "next"]);
});

it("starts nothing that it could not write down", async () => {
  const { noteLoneAgent, loneAgentsIn, fileOf } = await server();
  const { startAlone } = await import("../../../server/session/alone-in-dir.js");
  // The file has been read by then, so it is the writing that fails: a folder is where it should be.
  await noteLoneAgent("before", "/wt/7");
  const file = fileOf();
  rmSync(file);
  mkdirSync(path.join(file, "in-the-way"), { recursive: true });
  const start = vi.fn(async () => undefined);
  await expect(startAlone("own", "/wt/7", start)).rejects.toThrow();
  expect(start).not.toHaveBeenCalled();
  expect(loneAgentsIn("/wt/7", "old")).toEqual(["before"]);
});

it("reads again what could not be read as it began, and what the server before it wrote until it listened", async () => {
  const first = await server();
  await first.noteLoneAgent("own", "/wt/7");
  const file = first.fileOf();
  const text = readFileSync(file, "utf8");
  rmSync(file);
  mkdirSync(file);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const second = await server();
  expect(second.loneAgentsIn("/wt/7", "old")).toEqual([]);
  // Nobody is let in where one may be, and only there.
  const { notBesideReason } = await import("../../../server/session/alone-in-dir.js");
  const { replacedReason } = await import("../../../server/session/replaced-in-dir.js");
  const { reviewWorktreesRootDir, worktreesRootDir } = await import("../../../server/config/worktree/worktree-task.js");
  const { ptys } = await import("../../../server/session/registry.js");
  const worktree = path.join(worktreesRootDir(), "r-12345678", "7");
  const reasons = async (dir: string) => [notBesideReason("old", dir), await replacedReason("old", dir)];
  for (const dir of [worktree, path.join(reviewWorktreesRootDir(), "r", "7")])
    expect(await reasons(dir)).toEqual([expect.stringContaining("cannot tell whether"), expect.stringContaining("cannot tell whether")]);
  expect(await reasons("/wt/7")).toEqual([null, null]);
  ptys.set("old", { cwd: worktree, agent: "claude" } as never);
  expect(await replacedReason("old", worktree)).toBeNull();
  ptys.clear();
  rmSync(file, { recursive: true });
  writeFileSync(file, text);
  expect(await reasons(worktree)).toEqual([null, null]);
  expect(second.loneAgentsIn("/wt/7", "old")).toEqual(["own"]);
  await first.noteLoneAgent("late", "/wt/7");
  expect(second.loneAgentsIn("/wt/7", "old")).toEqual(["own"]);
  second.readLoneAgentsAgain();
  expect(second.loneAgentsIn("/wt/7", "old")).toEqual(["own", "late"]);
});

it.each(["[{", '[{"session":"own"}]'])("starts none and leaves the file as it is while it holds %s, until somebody has moved it away", async (damaged) => {
  const first = await server();
  await first.noteLoneAgent("own", "/wt/7");
  const file = first.fileOf();
  writeFileSync(file, damaged);
  const told = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const second = await server();
  expect(told).toHaveBeenCalled();
  await expect(second.noteLoneAgent("next", "/wt/8")).rejects.toThrow("close every implementer and reviewer that still runs, and move it away then");
  expect(readFileSync(file, "utf8")).toBe(damaged);
  rmSync(file);
  await second.noteLoneAgent("next", "/wt/8");
  expect(second.loneAgentsIn("/wt/8", "old")).toEqual(["next"]);
});

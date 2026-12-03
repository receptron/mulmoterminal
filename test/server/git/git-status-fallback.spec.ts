// @vitest-environment node
import { describe, it, expect, vi } from "vitest";

// The one-process read failing (a timeout on a stalled machine) must not cost the answer: the long
// way still runs and says what it can, as the read did before it was one process.
const calls: string[][] = [];
vi.mock("../../../server/git/worktrees.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../server/git/worktrees.js")>();
  return {
    ...actual,
    gitTopLevel: async () => "/repo",
    git: async (args: string[]) => {
      calls.push(args);
      if (args[0] === "status" && args.includes("--porcelain=v2")) return { ok: false, stdout: "", code: null };
      if (args[0] === "symbolic-ref") return { ok: true, stdout: "main\n", code: 0 };
      if (args[0] === "status") return { ok: true, stdout: " M a.txt\n?? b.txt\n", code: 0 };
      if (args[0] === "rev-list") return { ok: true, stdout: "1\t2\n", code: 0 };
      return { ok: false, stdout: "", code: 1 };
    },
  };
});

const { gitStatus } = await import("../../../server/git/git-status.js");

describe("gitStatus when the one-process read fails", () => {
  it("answers from the long way instead", async () => {
    expect(await gitStatus("/repo", { fresh: true })).toEqual({ repo: true, branch: "main", detached: false, dirty: 2, ahead: 2, behind: 1, upstream: true });
    expect(calls.some((args) => args.includes("--porcelain=v2"))).toBe(true);
  });
});

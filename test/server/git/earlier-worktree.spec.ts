// @vitest-environment node
// Where a new implementer goes on (#4308), over real clones.
import { rmSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { findEarlierWorktree } from "../../../server/git/earlier-worktree.js";
import { createWorktree, git } from "../../../server/git/worktrees.js";
import { makeTempDir } from "../../support/tempDir.js";
import { GIT_TEST_TIMEOUT_MS, rmDirRetrying } from "./wtTestUtil.js";

let root: string;
let clone: string;
let earlier: { worktree: string; branch: string; startedAtMs: number };

async function repository(name: string): Promise<string> {
  const dir = path.join(root, name);
  await git(["init", "-q", "-b", "main", dir], root);
  await git(["-c", "user.email=t@t.t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "first"], dir);
  return dir;
}

beforeEach(async () => {
  root = makeTempDir("mt-earlier-");
  clone = await repository("clone");
  const made = await createWorktree(clone, "fix it", 7);
  if (!made) throw new Error("no worktree");
  earlier = { worktree: made.path, branch: made.branch, startedAtMs: 1 };
}, GIT_TEST_TIMEOUT_MS);
afterEach(() => rmDirRetrying(root));

it("is the worktree of before, also beside another one of the same issue", async () => {
  const second = await createWorktree(clone, "fix it", 7);
  expect(second?.path).not.toBe(earlier.worktree);
  expect(await findEarlierWorktree(earlier)(clone, 7)).toMatchObject({ branch: earlier.branch });
  const later = { worktree: second?.path ?? "", branch: second?.branch ?? "", startedAtMs: 1 };
  expect(await findEarlierWorktree(later)(clone, 7)).toMatchObject({ branch: later.branch });
});

it("is nowhere when that worktree is on another branch or belongs to another clone", async () => {
  await expect(findEarlierWorktree(earlier)(await repository("other"), 7)).rejects.toThrow(`${earlier.worktree}, on the branch ${earlier.branch}`);
  await git(["checkout", "-q", "-b", "issue/7-another"], earlier.worktree);
  await expect(findEarlierWorktree(earlier)(clone, 7)).rejects.toThrow("no such worktree on that branch");
});

it("is any of the issue's, or a new one, once that worktree is gone", async () => {
  rmSync(earlier.worktree, { recursive: true });
  expect(await findEarlierWorktree(earlier)(clone, 7)).toBeNull();
  const second = await createWorktree(clone, "fix it", 7);
  expect(await findEarlierWorktree(earlier)(clone, 7)).toMatchObject({ branch: second?.branch });
});

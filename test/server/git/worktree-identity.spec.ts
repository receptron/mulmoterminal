// @vitest-environment node
import { cpSync, rmSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { git, gitTopLevel } from "../../../server/git/worktrees.js";
import { requireWorktreeOf } from "../../../server/git/worktree-identity.js";
import { makeTempDir } from "../../support/tempDir.js";
import { GIT_TEST_TIMEOUT_MS, rmDirRetrying } from "./wtTestUtil.js";

const BRANCH = "issue/7";
const AS_ANYBODY = ["-c", "user.email=t@t.t", "-c", "user.name=t"];
let root: string;
let clone: string;
let worktree: string;

async function repository(name: string): Promise<string> {
  const dir = path.join(root, name);
  await git(["init", "-q", "-b", "main", dir], root);
  await git([...AS_ANYBODY, "commit", "-q", "--allow-empty", "-m", "first"], dir);
  return dir;
}

beforeEach(async () => {
  root = makeTempDir("mt-identity-");
  root = (await gitTopLevel(root)) ?? root;
  clone = await repository("clone");
  worktree = path.join(root, "wt");
  await git(["worktree", "add", "-q", "-b", BRANCH, worktree], clone);
}, GIT_TEST_TIMEOUT_MS);
afterEach(() => rmDirRetrying(root));

it("takes a worktree of the clone that is on the branch", async () => {
  await expect(requireWorktreeOf(clone, worktree, BRANCH)).resolves.toBeUndefined();
  await expect(requireWorktreeOf(worktree, worktree, BRANCH)).resolves.toBeUndefined();
});

it("knows the branch where a tag is called the same", async () => {
  await git(["tag", BRANCH], clone);
  await expect(requireWorktreeOf(clone, worktree, BRANCH)).resolves.toBeUndefined();
});

it("refuses one on another branch, or on none", async () => {
  await expect(requireWorktreeOf(clone, worktree, "issue/8")).rejects.toThrow("is not on issue/8");
  await git(["checkout", "-q", "--detach"], worktree);
  await expect(requireWorktreeOf(clone, worktree, BRANCH)).rejects.toThrow("is not on issue/7");
  await expect(requireWorktreeOf(clone, worktree, null)).rejects.toThrow("is not on a branch");
});

it("refuses another checkout in its place, on a branch of the same name, and a directory of no repository", async () => {
  const other = await repository("other");
  await git(["checkout", "-q", "-b", BRANCH], other);
  rmSync(worktree, { recursive: true });
  await expect(requireWorktreeOf(clone, worktree, BRANCH)).rejects.toThrow("is not a worktree of");
  cpSync(other, worktree, { recursive: true });
  await expect(requireWorktreeOf(clone, worktree, BRANCH)).rejects.toThrow("is not a worktree of");
});

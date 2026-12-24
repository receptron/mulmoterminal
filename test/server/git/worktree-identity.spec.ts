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
const as = (of: string, branch: string | null = BRANCH) => ({ clone: of, repo: "o/r", branch });
let root: string;
let clone: string;
let worktree: string;

async function repository(name: string): Promise<string> {
  const dir = path.join(root, name);
  await git(["init", "-q", "-b", "main", dir], root);
  await git([...AS_ANYBODY, "commit", "-q", "--allow-empty", "-m", "first"], dir);
  await git(["remote", "add", "origin", "https://github.com/O/r.git"], dir);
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
  await expect(requireWorktreeOf(as(clone), worktree)).resolves.toBeUndefined();
  await expect(requireWorktreeOf(as(worktree), worktree)).resolves.toBeUndefined();
});

it("knows the branch where a tag is called the same", async () => {
  await git(["tag", BRANCH], clone);
  await expect(requireWorktreeOf(as(clone), worktree)).resolves.toBeUndefined();
});

it("refuses one on another branch, or on none", async () => {
  await expect(requireWorktreeOf(as(clone, "issue/8"), worktree)).rejects.toThrow("is not on issue/8");
  // The start of the one it is on.
  await expect(requireWorktreeOf(as(clone, "issue/"), worktree)).rejects.toThrow("is not on issue/");
  await git(["checkout", "-q", "--detach"], worktree);
  await expect(requireWorktreeOf(as(clone), worktree)).rejects.toThrow("is not on issue/7");
  await expect(requireWorktreeOf(as(clone, null), worktree)).rejects.toThrow("is not on a branch");
});

it("refuses another checkout in its place, on a branch of the same name, and a directory of no repository", async () => {
  const other = await repository("other");
  await git(["checkout", "-q", "-b", BRANCH], other);
  rmSync(worktree, { recursive: true });
  await expect(requireWorktreeOf(as(clone), worktree)).rejects.toThrow("is not a worktree of");
  cpSync(other, worktree, { recursive: true });
  await expect(requireWorktreeOf(as(clone), worktree)).rejects.toThrow("is not a worktree of");
});

it("refuses a worktree with an origin of its own that is another repository, or with none", async () => {
  await git(["config", "extensions.worktreeConfig", "true"], clone);
  await git(["config", "--worktree", "remote.origin.url", "https://github.com/o/other.git"], worktree);
  await expect(requireWorktreeOf(as(clone), worktree)).rejects.toThrow("is not a checkout of o/r");
  await git(["config", "--worktree", "--unset", "remote.origin.url"], worktree);
  await expect(requireWorktreeOf(as(clone), worktree)).resolves.toBeUndefined();
  await git(["remote", "remove", "origin"], clone);
  await expect(requireWorktreeOf(as(clone), worktree)).rejects.toThrow("is not a checkout of o/r");
});

// @vitest-environment node
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { projectOfDir } from "../../../server/git/dir-project";
import { git as runGit } from "../../../server/git/worktrees";

const root = realpathSync(mkdtempSync(path.join(tmpdir(), "dir-project-")));
afterAll(() => rmSync(root, { recursive: true, force: true }));

async function git(dir: string, ...args: string[]): Promise<void> {
  const ran = await runGit(["-c", "user.name=t", "-c", "user.email=t@t", ...args], dir);
  if (!ran.ok) throw new Error(`git ${args.join(" ")} exited with ${ran.code}`);
}
async function clone(name: string, remote: string | null): Promise<string> {
  const dir = path.join(root, name);
  mkdirSync(path.join(dir, "sub"), { recursive: true });
  await git(dir, "init", "-q");
  await git(dir, "commit", "-q", "--allow-empty", "-m", "first");
  if (remote) await git(dir, "remote", "add", "origin", remote);
  return dir;
}
async function worktreeOf(dir: string, name: string): Promise<string> {
  const worktree = path.join(root, "worktrees", name);
  await git(dir, "worktree", "add", "-q", "-b", name, worktree);
  return worktree;
}

describe("projectOfDir (#4387)", () => {
  afterEach(() => vi.useRealTimers());

  it("is the repository the remote names, for its clones and worktrees alike", async () => {
    const one = await clone("one", "https://github.com/Acme/App.git");
    const two = await clone("two", "git@github.com:acme/app.git");
    const tree = await worktreeOf(one, "task");
    expect(await projectOfDir(one)).toEqual({ key: "acme/app", name: "Acme/App" });
    expect((await projectOfDir(two)).key).toBe("acme/app");
    expect((await projectOfDir(tree)).key).toBe("acme/app");
  });

  it("is the clone, for the worktrees and folders of one with no remote", async () => {
    const dir = await clone("local", null);
    const tree = await worktreeOf(dir, "local-task");
    const own = { key: dir, name: dir };
    expect(await Promise.all([dir, path.join(dir, "sub"), tree].map(projectOfDir))).toEqual([own, own, own]);
  });

  it("is looked up again once ten minutes have passed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const dir = await clone("moved", "https://github.com/Acme/Before.git");
    expect((await projectOfDir(dir)).key).toBe("acme/before");
    await git(dir, "remote", "set-url", "origin", "https://github.com/Acme/After.git");
    vi.setSystemTime(Date.now() + 10 * 60_000 - 1000);
    expect((await projectOfDir(dir)).key).toBe("acme/before");
    vi.setSystemTime(Date.now() + 1000);
    expect((await projectOfDir(dir)).key).toBe("acme/after");
  });

  it("is the directory itself outside git", async () => {
    const dir = path.join(root, "plain");
    mkdirSync(dir);
    expect(await projectOfDir(dir)).toEqual({ key: dir, name: dir });
  });
});

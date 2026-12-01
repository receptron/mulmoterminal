// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { makeTempDir } from "../../support/tempDir.js";
import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { createWorktree, gitTopLevel } from "../../../server/git/worktrees.js";
import { compareUrl, pushWorktree, createOrOpenPR } from "../../../server/git/worktree-pr.js";
import { rmDirRetrying, GIT_TEST_TIMEOUT_MS } from "./wtTestUtil.js";

// git runs for real here — the point of these tests is a real repo, a real worktree and a real
// push. `gh` does not: it is the one external binary the suite would otherwise start, and two
// cold `gh.exe` starts cost ~19s of this file's 30s budget on the Windows runner while the same
// tests' git work costs ~2s (#1481). "No CLI can answer here" is the CONDITION being tested, so
// say it, rather than leaving it to whatever `gh` the machine happens to have.
vi.mock("../../../server/git/spawn-collect.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../server/git/spawn-collect.js")>();
  const spawnCollect: typeof actual.spawnCollect = (bin, args, opts) =>
    bin === "git" ? actual.spawnCollect(bin, args, opts) : Promise.resolve({ ok: false, stdout: "", stderr: `${bin}: no such CLI here` });
  return { ...actual, spawnCollect };
});

describe("compareUrl", () => {
  it("builds the GitHub compare/open-PR url, keeping the branch slash raw", () => {
    expect(compareUrl("https://github.com/owner/repo", "main", "agent/fix-login")).toBe(
      "https://github.com/owner/repo/compare/main...agent/fix-login?expand=1",
    );
  });
});

describe("push / PR actions", () => {
  let repo: string;
  let home: string;
  let remote: string;
  const hasGit = (() => {
    try {
      // eslint-disable-next-line sonarjs/no-os-command-from-path -- 'git' from PATH in a test; argv only, no shell
      execFileSync("git", ["--version"], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  })();

  const g = (dir: string, ...a: string[]) =>
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- 'git' from PATH in a test; argv only, no shell
    execFileSync("git", ["-C", dir, ...a], { stdio: "ignore" });

  beforeEach(async () => {
    home = makeTempDir("mt-pr-home-");
    process.env.MULMOTERMINAL_HOME = home;
    repo = makeTempDir("mt-pr-repo-");
    remote = makeTempDir("mt-pr-remote-");
    if (!hasGit) return;
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- 'git' from PATH in a test; argv only, no shell
    execFileSync("git", ["init", "--bare", "-b", "main", remote], { stdio: "ignore" });
    g(repo, "init", "-b", "main");
    g(repo, "config", "user.email", "t@t.t");
    g(repo, "config", "user.name", "t");
    writeFileSync(path.join(repo, "README.md"), "hi\n");
    g(repo, "add", "-A");
    g(repo, "commit", "-m", "init");
    // Adopt git's toplevel string so worktreesRoot() hashes the same form the engine does.
    repo = (await gitTopLevel(repo)) ?? repo;
  }, GIT_TEST_TIMEOUT_MS);
  afterEach(() => {
    delete process.env.MULMOTERMINAL_HOME;
    rmDirRetrying(home);
    rmDirRetrying(repo);
    rmDirRetrying(remote);
  });

  it.skipIf(!hasGit)(
    "pushes the worktree branch to origin",
    async () => {
      g(repo, "remote", "add", "origin", remote);
      const wt = await createWorktree(repo, "fix login");
      if (!wt) throw new Error("expected a worktree");
      writeFileSync(path.join(wt.path, "a.txt"), "x");
      g(wt.path, "add", "-A");
      g(wt.path, "commit", "-m", "work");

      const res = await pushWorktree(wt.path);
      expect(res).toEqual({ ok: true, branch: "agent/fix-login" });
      // the branch now exists on the bare remote
      const refs = execFileSync("git", ["-C", remote, "branch", "--list", "agent/fix-login"], { encoding: "utf8" }); // eslint-disable-line sonarjs/no-os-command-from-path
      expect(refs).toContain("agent/fix-login");
    },
    GIT_TEST_TIMEOUT_MS,
  );

  it.skipIf(!hasGit)(
    "refuses to push when there is no origin remote",
    async () => {
      const wt = await createWorktree(repo, "no-remote");
      if (!wt) throw new Error("expected a worktree");
      expect(await pushWorktree(wt.path)).toEqual({ ok: false, reason: "no-remote" });
    },
    GIT_TEST_TIMEOUT_MS,
  );

  it.skipIf(!hasGit)(
    "refuses a path that isn't a managed worktree",
    async () => {
      expect(await pushWorktree(repo)).toEqual({ ok: false, reason: "not-worktree" });
    },
    GIT_TEST_TIMEOUT_MS,
  );

  it.skipIf(!hasGit)(
    "createOrOpenPR pushes, then reports no-forge for a remote on no forge it knows",
    async () => {
      g(repo, "remote", "add", "origin", remote); // a local bare remote, not github.com
      const wt = await createWorktree(repo, "feature");
      if (!wt) throw new Error("expected a worktree");
      writeFileSync(path.join(wt.path, "a.txt"), "x");
      g(wt.path, "add", "-A");
      g(wt.path, "commit", "-m", "work");

      const res = await createOrOpenPR(wt.path);
      // No CLI can make or find the request (stubbed above) and the remote is on no forge we
      // know → no page to fall back to
      expect(res.ok).toBe(false);
      expect(res.reason).toBe("no-forge");
      // but the push half still landed the branch on the remote
      const refs = execFileSync("git", ["-C", remote, "branch", "--list", "agent/feature"], { encoding: "utf8" }); // eslint-disable-line sonarjs/no-os-command-from-path
      expect(refs).toContain("agent/feature");
      // (the compare-url SUCCESS path can't be exercised locally — origin can't be
      // both a pushable bare repo and github.com — so compareUrl() is unit-tested
      // above and the gh→fallback wiring is covered by this no-github case.)
    },
    GIT_TEST_TIMEOUT_MS,
  );
});

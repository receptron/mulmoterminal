// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { makeTempDir } from "../../support/tempDir.js";
import type { Express } from "express";
import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { mountWorktreeRoutes } from "../../../server/git/worktree-routes.js";
import { createWorktree, worktreesRoot, gitTopLevel } from "../../../server/git/worktrees.js";
import { rmDirRetrying, GIT_TEST_TIMEOUT_MS } from "./wtTestUtil.js";

interface FakeRes {
  statusCode: number;
  payload: unknown;
  status(code: number): FakeRes;
  json(body: unknown): FakeRes;
  end(): FakeRes;
}
function makeRes(): FakeRes {
  return {
    statusCode: 200,
    payload: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.payload = body;
      return this;
    },
    end() {
      return this;
    },
  };
}

type Handler = (req: { headers: { origin?: string }; query?: Record<string, unknown>; body?: unknown }, res: FakeRes) => unknown;
type MountedHandler = (
  req: { headers: { origin?: string }; query?: Record<string, unknown>; body?: unknown; method: string; path: string },
  res: FakeRes,
) => unknown;

// Capture the mounted handlers keyed by "METHOD path" so each can be invoked with
// a mock req/res — no HTTP server needed (mirrors gitRemote.spec). Each is wrapped to
// carry the method and path Express would have set: the origin guard reads both, since it
// is the same rule the central gate applies (a safe method is never judged by origin).
function routes(isAllowedOrigin: (o?: string) => boolean, homeDir?: string): Record<string, Handler> {
  const map: Record<string, Handler> = {};
  const capture =
    (method: string) =>
    (p: string, h: MountedHandler): void => {
      map[`${method} ${p}`] = (req, res) => h({ ...req, method, path: p }, res);
    };
  const app = { get: capture("GET"), post: capture("POST") } as unknown as Express;
  mountWorktreeRoutes(app, homeDir === undefined ? { isAllowedOrigin } : { isAllowedOrigin, homeDir });
  return map;
}

const allow = () => true;
const deny = () => false;

describe("worktree routes: origin guard + validation", () => {
  it("rejects create and remove from a disallowed origin (403)", async () => {
    const r = routes(deny);
    const c = makeRes();
    await r["POST /api/worktrees/create"]({ headers: { origin: "https://evil.example" }, body: { repoDir: "/x", task: "t" } }, c);
    expect(c.statusCode).toBe(403);
    const d = makeRes();
    await r["POST /api/worktrees/remove"]({ headers: { origin: "https://evil.example" }, body: { repoDir: "/x", path: "/y" } }, d);
    expect(d.statusCode).toBe(403);
  });

  it("403s a cleanup removal from a disallowed origin, 400s one without repoDir or path", async () => {
    const denied = makeRes();
    await routes(deny)["POST /api/worktrees/cleanup/remove"]({ headers: { origin: "https://evil.example" }, body: { repoDir: "/x", path: "/y" } }, denied);
    expect(denied.statusCode).toBe(403);
    const missing = makeRes();
    await routes(allow)["POST /api/worktrees/cleanup/remove"]({ headers: {}, body: { repoDir: "/x" } }, missing);
    expect(missing.statusCode).toBe(400);
  });

  it("400s create when the task is missing or blank", async () => {
    const r = routes(allow);
    const a = makeRes();
    await r["POST /api/worktrees/create"]({ headers: {}, body: { repoDir: "/x" } }, a);
    expect(a.statusCode).toBe(400);
    const b = makeRes();
    await r["POST /api/worktrees/create"]({ headers: {}, body: { repoDir: "/x", task: "   " } }, b);
    expect(b.statusCode).toBe(400);
  });

  // Refused rather than dropped: the number ends up in the branch name and from there in the
  // PR's `Fixes`, so creating an UNANCHORED worktree would look like it worked and only diverge
  // later, when nothing closes the issue.
  it.each([["0"], ["-1"], ["1.5"], ['"1171"'], ["null"]])("400s create when issue is %s", async (literal) => {
    const res = makeRes();
    await routes(allow)["POST /api/worktrees/create"]({ headers: {}, body: { repoDir: "/x", task: "t", issue: JSON.parse(literal) } }, res);
    expect(res.statusCode).toBe(400);
  });

  it("400s remove when repoDir or path is missing", async () => {
    const r = routes(allow);
    const res = makeRes();
    await r["POST /api/worktrees/remove"]({ headers: {}, body: { repoDir: "/x" } }, res);
    expect(res.statusCode).toBe(400);
  });

  it("403s push and pr from a disallowed origin, 400s when cwd is missing", async () => {
    const denied = routes(deny);
    for (const route of ["POST /api/worktrees/push", "POST /api/worktrees/pr"] as const) {
      const r403 = makeRes();
      await denied[route]({ headers: { origin: "https://evil.example" }, body: { cwd: "/x" } }, r403);
      expect(r403.statusCode).toBe(403);
    }
    const allowed = routes(allow);
    for (const route of ["POST /api/worktrees/push", "POST /api/worktrees/pr"] as const) {
      const r400 = makeRes();
      await allowed[route]({ headers: {}, body: {} }, r400);
      expect(r400.statusCode).toBe(400);
    }
  });

  it("reports isGit:false for a non-git dir", async () => {
    const dir = makeTempDir("wt-routes-plain-");
    try {
      const res = makeRes();
      await routes(allow)["GET /api/worktrees"]({ headers: {}, query: { cwd: dir } }, res);
      expect(res.payload).toEqual({ isGit: false, base: null, worktrees: [] });
    } finally {
      rmDirRetrying(dir);
    }
  });

  it("GET /api/worktrees/diff returns isWorktree:false for a missing/non-worktree cwd", async () => {
    const r = routes(allow);
    const a = makeRes();
    await r["GET /api/worktrees/diff"]({ headers: {}, query: {} }, a); // no cwd
    expect(a.payload).toMatchObject({ isWorktree: false, files: [], patch: "" });
    const b = makeRes();
    await r["GET /api/worktrees/diff"]({ headers: {}, query: { cwd: "/no/such/dir" } }, b);
    expect(b.payload).toMatchObject({ isWorktree: false });
  });
});

// Drive the real create → list → remove lifecycle through the HTTP handlers,
// against a temp git repo with the managed root redirected to a temp dir.
describe("worktree routes: create → list → remove lifecycle", () => {
  let repo: string;
  let home: string;
  const hasGit = (() => {
    try {
      // eslint-disable-next-line sonarjs/no-os-command-from-path -- 'git' from PATH in a test; argv only, no shell
      execFileSync("git", ["--version"], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  })();

  beforeEach(async () => {
    home = makeTempDir("wt-routes-home-");
    process.env.MULMOTERMINAL_HOME = home;
    repo = makeTempDir("wt-routes-repo-");
    if (!hasGit) return;
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- 'git' from PATH in a test; argv only, no shell
    const g = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { stdio: "ignore" });
    g("init", "-b", "main");
    g("config", "user.email", "t@t.t");
    g("config", "user.name", "t");
    writeFileSync(path.join(repo, "README.md"), "hi");
    g("add", "-A");
    g("commit", "-m", "init");
    // Adopt git's toplevel string so worktreesRoot() hashes the same form the routes do.
    repo = (await gitTopLevel(repo)) ?? repo;
  }, GIT_TEST_TIMEOUT_MS);
  afterEach(() => {
    delete process.env.MULMOTERMINAL_HOME;
    rmDirRetrying(home);
    rmDirRetrying(repo);
  });

  it.skipIf(!hasGit)(
    "creates, lists (with dirty), refuses a dirty remove, then force-removes",
    async () => {
      const r = routes(allow);

      const created = makeRes();
      await r["POST /api/worktrees/create"]({ headers: {}, body: { repoDir: repo, task: "Fix Login" } }, created);
      expect(created.statusCode).toBe(200);
      const wt = created.payload as { path: string; branch: string };
      expect(wt.branch).toBe("agent/fix-login");

      const listed = makeRes();
      await r["GET /api/worktrees"]({ headers: {}, query: { cwd: repo } }, listed);
      const body = listed.payload as { isGit: boolean; base: string; worktrees: { task: string; dirty: boolean }[] };
      expect(body.isGit).toBe(true);
      // `session: null` is what makes the row start a fresh one: a worktree created a moment ago
      // has no conversation to resume and nobody holding it (#1207).
      expect(body.worktrees).toEqual([{ path: wt.path, branch: "agent/fix-login", head: expect.any(String), task: "fix-login", dirty: false, session: null }]);

      writeFileSync(path.join(wt.path, "new.txt"), "x");
      const listed2 = makeRes();
      await r["GET /api/worktrees"]({ headers: {}, query: { cwd: repo } }, listed2);
      expect((listed2.payload as { worktrees: { dirty: boolean }[] }).worktrees[0].dirty).toBe(true);

      const refused = makeRes();
      await r["POST /api/worktrees/remove"]({ headers: {}, body: { repoDir: repo, path: wt.path } }, refused);
      expect(refused.statusCode).toBe(409);
      expect(refused.payload).toEqual({ ok: false, reason: "dirty" });

      const removed = makeRes();
      await r["POST /api/worktrees/remove"]({ headers: {}, body: { repoDir: repo, path: wt.path, force: true, deleteBranch: true } }, removed);
      expect(removed.statusCode).toBe(200);
      expect(removed.payload).toEqual({ ok: true });

      const empty = makeRes();
      await r["GET /api/worktrees"]({ headers: {}, query: { cwd: repo } }, empty);
      expect((empty.payload as { worktrees: unknown[] }).worktrees).toEqual([]);
    },
    GIT_TEST_TIMEOUT_MS,
  );

  // The launch form sends the directory as typed: `~/repo` must reach the same repo, through
  // every route the form calls with it — list, create and remove.
  it.skipIf(!hasGit)(
    "expands a leading ~ in cwd and repoDir to the home directory",
    async () => {
      const r = routes(allow, path.dirname(repo));
      const typed = `~/${path.basename(repo)}`;

      const created = makeRes();
      await r["POST /api/worktrees/create"]({ headers: {}, body: { repoDir: typed, task: "Tilde" } }, created);
      expect(created.statusCode).toBe(200);
      const wt = created.payload as { path: string };

      const listed = makeRes();
      await r["GET /api/worktrees"]({ headers: {}, query: { cwd: typed } }, listed);
      expect(listed.payload).toMatchObject({ isGit: true, worktrees: [{ path: wt.path }] });

      const removed = makeRes();
      await r["POST /api/worktrees/remove"]({ headers: {}, body: { repoDir: typed, path: wt.path, force: true, deleteBranch: true } }, removed);
      expect(removed.statusCode).toBe(200);
    },
    GIT_TEST_TIMEOUT_MS,
  );

  it.skipIf(!hasGit)(
    "passes an issue number through to the branch name",
    async () => {
      const created = makeRes();
      await routes(allow)["POST /api/worktrees/create"]({ headers: {}, body: { repoDir: repo, task: "Anchor it", issue: 1171 } }, created);
      expect(created.statusCode).toBe(200);
      expect((created.payload as { branch: string }).branch).toBe("issue/1171-anchor-it");
    },
    GIT_TEST_TIMEOUT_MS,
  );

  it.skipIf(!hasGit)(
    "409s a remove of the main checkout (not under the managed root)",
    async () => {
      const res = makeRes();
      await routes(allow)["POST /api/worktrees/remove"]({ headers: {}, body: { repoDir: repo, path: repo } }, res);
      expect(res.statusCode).toBe(409);
      expect(res.payload).toEqual({ ok: false, reason: "not-managed" });
    },
    GIT_TEST_TIMEOUT_MS,
  );

  it.skipIf(!hasGit)(
    "treats a non-boolean force as false (no accidental force-delete of a dirty worktree)",
    async () => {
      const r = routes(allow);
      const created = makeRes();
      await r["POST /api/worktrees/create"]({ headers: {}, body: { repoDir: repo, task: "wip" } }, created);
      const wt = created.payload as { path: string };
      writeFileSync(path.join(wt.path, "dirty.txt"), "x"); // make it dirty

      // the string "false" is truthy in JS — strict validation must NOT force-remove
      const res = makeRes();
      await r["POST /api/worktrees/remove"]({ headers: {}, body: { repoDir: repo, path: wt.path, force: "false", deleteBranch: "false" } }, res);
      expect(res.statusCode).toBe(409);
      expect(res.payload).toEqual({ ok: false, reason: "dirty" });
    },
    GIT_TEST_TIMEOUT_MS,
  );

  it.skipIf(!hasGit)(
    "500s an internal git failure (managed path, but not a registered worktree)",
    async () => {
      await createWorktree(repo, "real"); // makes the managed root dir exist
      const ghost = path.join(worktreesRoot(repo), "ghost"); // under the root, but no worktree there
      const res = makeRes();
      await routes(allow)["POST /api/worktrees/remove"]({ headers: {}, body: { repoDir: repo, path: ghost } }, res);
      expect(res.statusCode).toBe(500);
      expect(res.payload).toEqual({ ok: false, reason: "failed" });
    },
    GIT_TEST_TIMEOUT_MS,
  );

  it.skipIf(!hasGit)(
    "POST /api/worktrees/push 200s with the branch (and 409s with no remote)",
    async () => {
      const r = routes(allow);
      const created = makeRes();
      await r["POST /api/worktrees/create"]({ headers: {}, body: { repoDir: repo, task: "ship it" } }, created);
      const wt = created.payload as { path: string };
      writeFileSync(path.join(wt.path, "a.txt"), "x");
      // eslint-disable-next-line sonarjs/no-os-command-from-path -- 'git' from PATH in a test; argv only, no shell
      execFileSync("git", ["-C", wt.path, "add", "-A"], { stdio: "ignore" });
      // eslint-disable-next-line sonarjs/no-os-command-from-path -- 'git' from PATH in a test; argv only, no shell
      execFileSync("git", ["-C", wt.path, "commit", "-m", "work"], { stdio: "ignore" });

      const noRemote = makeRes();
      await r["POST /api/worktrees/push"]({ headers: {}, body: { cwd: wt.path } }, noRemote);
      expect(noRemote.statusCode).toBe(409);
      expect(noRemote.payload).toMatchObject({ ok: false, reason: "no-remote" });

      const remote = makeTempDir("wt-routes-remote-");
      try {
        // eslint-disable-next-line sonarjs/no-os-command-from-path -- 'git' from PATH in a test; argv only, no shell
        execFileSync("git", ["init", "--bare", "-b", "main", remote], { stdio: "ignore" });
        // eslint-disable-next-line sonarjs/no-os-command-from-path -- 'git' from PATH in a test; argv only, no shell
        execFileSync("git", ["-C", repo, "remote", "add", "origin", remote], { stdio: "ignore" });

        const pushed = makeRes();
        await r["POST /api/worktrees/push"]({ headers: {}, body: { cwd: wt.path } }, pushed);
        expect(pushed.statusCode).toBe(200);
        expect(pushed.payload).toEqual({ ok: true, branch: "agent/ship-it" });
      } finally {
        rmDirRetrying(remote);
      }
    },
    GIT_TEST_TIMEOUT_MS,
  );
});

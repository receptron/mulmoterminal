// @vitest-environment node
// An agent the server started alone in a worktree is not joined by the one that ended there before (#4308).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { makeTempDir } from "../../support/tempDir.js";
import { rmDirRetrying, GIT_TEST_TIMEOUT_MS } from "../git/wtTestUtil.js";

const known = vi.hoisted(() => ({ sessions: [] as string[], dirs: new Map<string, string[]>() as Map<string, string[]> | null, users: [] as string[] }));
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxAgentDirs: async () => known.dirs,
  tmuxHasSessionAsync: async (id: string) => known.sessions.includes(id),
}));
vi.mock("../../../server/session/user-sessions.js", () => ({ openedByUser: async (session: string) => known.users.includes(session) }));

const { giveNoCellBeside, replacedReason } = await import("../../../server/session/replaced-in-dir.js");
const { createWorktree, gitTopLevel } = await import("../../../server/git/worktrees.js");
const { markDevTerminalSession, markUnplacedSession, ptys, unplacedSessionRows } = await import("../../../server/session/registry.js");

const idOf = (last: number): string => `99999999-2222-3333-4444-55555555555${last}`;
const [ENDED, OTHER] = [idOf(0), idOf(9)];

const hasGit = (() => {
  try {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- 'git' from PATH in a test; argv only, no shell
    execFileSync("git", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

let repo = "";
let home = "";
let worktree = "";

beforeEach(async () => {
  ptys.clear();
  home = makeTempDir("wt-limit-home-");
  process.env.MULMOTERMINAL_HOME = home;
  repo = makeTempDir("wt-limit-repo-");
  if (!hasGit) return;
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- 'git' from PATH in a test; argv only, no shell
  const git = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { stdio: "ignore" });
  git("init", "-b", "main");
  git("config", "user.email", "t@t.t");
  git("config", "user.name", "t");
  writeFileSync(path.join(repo, "README.md"), "hi");
  git("add", "-A");
  git("commit", "-m", "init");
  repo = (await gitTopLevel(repo)) ?? repo;
  worktree = (await createWorktree(repo, "fix login"))?.path ?? "";
}, GIT_TEST_TIMEOUT_MS);

afterEach(() => {
  ptys.clear();
  delete process.env.MULMOTERMINAL_HOME;
  Object.assign(known, { sessions: [], dirs: new Map(), users: [] });
  rmDirRetrying(home);
  rmDirRetrying(repo);
});

describe("giveNoCellBeside", () => {
  it("drops the wait of agents that ended there, and of nobody else", async () => {
    const [ended, inside, beside, shell, unknown, started] = [1, 2, 3, 4, 5, 6].map(idOf);
    const dir = process.cwd();
    markUnplacedSession(ended, "codex", true, dir);
    markUnplacedSession(inside, "claude", true, path.join(dir, "server"));
    markUnplacedSession(beside, "codex", true, `${dir}-2`);
    markUnplacedSession(shell, "shell", true, dir);
    // The directory of this one is not known, which is not the one the server runs in.
    markUnplacedSession(unknown, "codex", true);
    markUnplacedSession(started, "codex", false, dir);
    await giveNoCellBeside(started, dir);
    expect(unplacedSessionRows().map(({ id }) => id)).toEqual([beside, shell, unknown, started]);
  });
});

describe.skipIf(!hasGit)("replacedReason", () => {
  const startedHere = (id: string, agent: string, cwd: string) => ptys.set(id, { cwd, agent } as never);

  it("lets an ended one go on when nobody works there", async () => {
    startedHere(OTHER, "claude", `${worktree}-2`);
    expect(await replacedReason(ENDED, worktree)).toBeNull();
  });

  it("names the agent that works there now, with its terminal here or without", async () => {
    startedHere(OTHER, "codex", worktree);
    expect(await replacedReason(ENDED, worktree)).toContain(`${OTHER} already works in`);
    ptys.clear();
    known.dirs = new Map([[OTHER, [path.join(worktree, "server")]]]);
    expect(await replacedReason(ENDED, worktree)).toContain(`${OTHER} already works in`);
  });

  it("goes by the directory it remembers where tmux names none, as psmux does", async () => {
    known.dirs = new Map([[OTHER, []]]);
    expect(await replacedReason(ENDED, worktree)).toBeNull();
    markDevTerminalSession(OTHER, worktree);
    expect(await replacedReason(ENDED, worktree)).toContain(`${OTHER} already works in`);
  });

  it("leaves the user's own two beside each other, and a shell", async () => {
    startedHere(OTHER, "codex", worktree);
    known.users = [OTHER];
    expect(await replacedReason(ENDED, worktree)).toBeNull();
    startedHere(OTHER, "shell", worktree);
    known.users = [];
    expect(await replacedReason(ENDED, worktree)).toBeNull();
  });

  it("does not hold one that still runs, which is only connected to", async () => {
    startedHere(OTHER, "codex", worktree);
    // No agent of it is listed: only the shell beside it is left.
    known.sessions = [ENDED];
    expect(await replacedReason(ENDED, worktree)).toBeNull();
    known.sessions = [];
    startedHere(ENDED, "claude", worktree);
    expect(await replacedReason(ENDED, worktree)).toBeNull();
  });

  it("holds nobody outside a worktree of ours, or when tmux does not say who works there", async () => {
    startedHere(OTHER, "codex", repo);
    expect(await replacedReason(ENDED, repo)).toBeNull();
    startedHere(OTHER, "codex", worktree);
    known.dirs = null;
    expect(await replacedReason(ENDED, worktree)).toBeNull();
  });
});

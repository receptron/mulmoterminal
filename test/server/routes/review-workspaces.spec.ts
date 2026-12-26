// @vitest-environment node
// The reviewer MulmoTerminal starts (#3425): on the PR's head in a worktree of the repository's
// clone, as the author's own session, visible, and with codex's sandbox allowed the network.
import { worksAlready } from "../../../server/session/alone-in-dir.js";
import { describe, it, expect, vi } from "vitest";
import path from "node:path";
import { reviewWorkspaces, type ReviewWorkspaceDeps } from "../../../server/routes/review-workspaces.js";
import type { ReviewLoop } from "../../../server/routes/reviewLoop.js";
import type { SpawnIssueSession } from "../../../server/session/spawn/issue-session-spawn.js";

const AUTHOR = "0b7d2c1e-1111-4222-8333-944455556666";
const HEAD = "a".repeat(40);
const NEXT = "b".repeat(40);
// Built the way the code builds it, so the separator is the platform's (`\\` on Windows).
const WORKSPACE = path.join("/review", "owner-repo-pr7");
const SPEC = { repo: "owner/repo", pr: 7, head: HEAD, agent: "codex" as const, author: AUTHOR, seed: "Review pull request #7", onSeedSent: () => undefined };

function setup(overrides: Partial<ReviewWorkspaceDeps> = {}) {
  const gitCalls: [string, string][] = [];
  const present = new Set<string>();
  const spawn = vi.fn<SpawnIssueSession>(async (agent) => ({ sessionId: "rev-1", agent, seedRuns: true }));
  const recordSpawn = vi.fn<(child: string, parent: string) => void>();
  const markVisible = vi.fn();
  const deps: ReviewWorkspaceDeps = {
    cloneOf: async () => "/src/repo",
    root: () => "/review",
    worktree: {
      git: async (args, cwd) => {
        gitCalls.push([cwd, args.join(" ")]);
        if (args[0] === "worktree" && args[1] === "add") present.add(args[4] ?? "");
        if (args[0] === "worktree" && args[1] === "remove") present.delete(args[3] ?? "");
        return { ok: true, stdout: args[1] === "list" ? [...present].map((dir) => `worktree ${dir}`).join("\n") : "" };
      },
      exists: (dir) => present.has(dir),
      isSymlink: () => false,
      realpath: (dir) => dir,
    },
    spawn,
    recordSpawn,
    markVisible,
    requireNoAgentIn: async () => undefined,
    isInUse: async () => false,
    ...overrides,
  };
  return { workspaces: reviewWorkspaces(deps), gitCalls, present, spawn, recordSpawn, markVisible };
}

const loopOn = (workspace: string | null): ReviewLoop => ({
  repo: "owner/repo",
  pr: 7,
  author: AUTHOR,
  reviewer: "rev-1",
  workspace,
  rounds: [],
  running: false,
  launches: 0,
});

describe("reviewWorkspaces.start", () => {
  it("checks the head out, then starts the agent there on the request, the author's and visible, with the network", async () => {
    const { workspaces, gitCalls, spawn, recordSpawn, markVisible } = setup();
    expect(await workspaces.start(SPEC)).toEqual({ session: "rev-1", workspace: WORKSPACE, clone: "/src/repo" });
    expect(gitCalls.map(([, args]) => args)).toEqual(["fetch --quiet origin pull/7/head", `worktree add --quiet --detach ${WORKSPACE} ${HEAD}`]);
    expect(spawn).toHaveBeenCalledWith("codex", WORKSPACE, SPEC.seed, true, null, {
      ...{ networkAccess: true, neverAsk: true, alone: true },
      onSeedSent: SPEC.onSeedSent,
    });
    expect(recordSpawn).toHaveBeenCalledWith("rev-1", AUTHOR);
    expect(markVisible).toHaveBeenCalledWith("rev-1", "codex");
  });

  it("touches nothing where somebody works, or may work", async () => {
    const requireNoAgentIn = vi.fn<(dir: string) => Promise<void>>().mockRejectedValue(worksAlready("s", "it"));
    const { workspaces, gitCalls, spawn } = setup({ requireNoAgentIn });
    expect(await workspaces.start(SPEC)).toMatch(/session s already works in it.*ask the user whether its cell can be closed/);
    expect(requireNoAgentIn).toHaveBeenCalledWith(WORKSPACE);
    expect(gitCalls).toEqual([]);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("starts nothing without a clone", async () => {
    const { workspaces, spawn } = setup({ cloneOf: async () => null });
    expect(await workspaces.start(SPEC)).toMatch(/no local clone of owner\/repo/);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("starts nothing when the head cannot be checked out", async () => {
    const { workspaces, spawn } = setup({
      worktree: { git: async () => ({ ok: false, stdout: "" }), exists: () => false, isSymlink: () => false, realpath: (dir) => dir },
    });
    expect(await workspaces.start(SPEC)).toMatch(/could not fetch/);
    expect(spawn).not.toHaveBeenCalled();
  });
});

describe("reviewWorkspaces.start, when the spawn fails", () => {
  it("removes the worktree it just made and says why, rather than throwing", async () => {
    const { workspaces, gitCalls, present } = setup({
      spawn: vi.fn<SpawnIssueSession>(async () => {
        throw new Error("tmux refused");
      }),
    });
    expect(await workspaces.start(SPEC)).toMatch(/could not start the reviewer: tmux refused/);
    expect(gitCalls.at(-1)).toEqual(["/src/repo", `worktree remove --force ${WORKSPACE}`]);
    expect(present.size).toBe(0);
  });
});

describe("reviewWorkspaces.move / drop", () => {
  it("moves the worktree it made to the next head, from inside it", async () => {
    const { workspaces, gitCalls } = setup();
    const started = await workspaces.start(SPEC);
    if (typeof started === "string") throw new Error(started);
    expect(await workspaces.move(loopOn(started.workspace), NEXT, () => true)).toBeNull();
    expect(gitCalls.at(-1)).toEqual([started.workspace, `checkout --quiet --force --detach ${NEXT}`]);
  });

  it("leaves the worktree when a shell of the user's may be open in it", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { workspaces, gitCalls, present } = setup({ isInUse: async (dir) => dir === WORKSPACE });
    present.add(WORKSPACE);
    workspaces.adopt({ ...loopOn(WORKSPACE), clone: "/src/repo" });
    await workspaces.drop(loopOn(WORKSPACE));
    logged.mockRestore();
    expect(gitCalls.some(([, args]) => args.startsWith("worktree remove"))).toBe(false);
  });

  it("overwrites nothing for a round that is wanted no more by the time it was fetched", async () => {
    const { workspaces, gitCalls, present } = setup();
    present.add(WORKSPACE);
    workspaces.adopt({ ...loopOn(WORKSPACE), clone: "/src/repo" });
    expect(await workspaces.move(loopOn(WORKSPACE), NEXT, () => false)).toMatch(/ended meanwhile/);
    expect(gitCalls.some(([, args]) => args.startsWith("checkout"))).toBe(false);
  });

  it("overwrites nothing for a next round when somebody else came to work there meanwhile", async () => {
    const requireNoAgentIn = vi.fn<(dir: string, except?: string) => Promise<void>>().mockRejectedValue(worksAlready("other", "it"));
    const { workspaces, gitCalls, present } = setup({ requireNoAgentIn });
    present.add(WORKSPACE);
    workspaces.adopt({ ...loopOn(WORKSPACE), clone: "/src/repo" });
    const given = { ...loopOn(WORKSPACE), reviewer: "rev-1" };
    expect(await workspaces.move(given, NEXT, () => true)).toMatch(/session other already works in.*ask the user whether/);
    expect(requireNoAgentIn).toHaveBeenCalledWith(WORKSPACE, "rev-1");
    expect(gitCalls.some(([, args]) => args.startsWith("checkout"))).toBe(false);
  });

  it("holds up no next round when it cannot be told who works there", async () => {
    const { workspaces, present } = setup({ requireNoAgentIn: async () => Promise.reject(new Error("tmux did not say where its agents work")) });
    present.add(WORKSPACE);
    workspaces.adopt({ ...loopOn(WORKSPACE), clone: "/src/repo" });
    expect(await workspaces.move(loopOn(WORKSPACE), NEXT, () => true)).toBeNull();
  });

  it("asks for no cell to be closed when it only is not known who works there", async () => {
    const { workspaces } = setup({ requireNoAgentIn: async () => Promise.reject(new Error("tmux did not say where its agents work")) });
    const refused = await workspaces.start(SPEC);
    expect(refused).toMatch(/did not say.*again in a minute/);
    expect(refused).not.toMatch(/close/);
  });

  it("overwrites nothing for a new reviewer when somebody came to work there meanwhile", async () => {
    const requireNoAgentIn = vi.fn<(dir: string) => Promise<void>>().mockResolvedValueOnce(undefined).mockRejectedValue(worksAlready("s", "it"));
    const { workspaces, gitCalls, present, spawn } = setup({ requireNoAgentIn });
    present.add(WORKSPACE);
    expect(await workspaces.start(SPEC)).toMatch(/already works in it/);
    expect(gitCalls.some(([, args]) => args.startsWith("checkout"))).toBe(false);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("refuses to move or remove a directory it did not make", async () => {
    const { workspaces, gitCalls } = setup();
    expect(await workspaces.move(loopOn("/elsewhere"), NEXT, () => true)).toMatch(/not one this server made/);
    expect(await workspaces.move(loopOn(null), NEXT, () => true)).toMatch(/not one this server made/);
    await workspaces.drop(loopOn("/elsewhere"));
    await workspaces.drop(loopOn(null));
    expect(gitCalls).toEqual([]);
  });

  it("takes over one that the server before it made", async () => {
    const { workspaces, gitCalls, present } = setup();
    present.add(WORKSPACE);
    workspaces.adopt({ ...loopOn(WORKSPACE), clone: "/src/of-before" });
    expect(await workspaces.move(loopOn(WORKSPACE), NEXT, () => true)).toBeNull();
    await workspaces.drop(loopOn(WORKSPACE));
    expect(gitCalls.at(-1)).toEqual(["/src/of-before", `worktree remove --force ${WORKSPACE}`]);
  });

  it("removes the worktree it made through the clone, once", async () => {
    const { workspaces, gitCalls, present } = setup();
    const started = await workspaces.start(SPEC);
    if (typeof started === "string") throw new Error(started);
    await workspaces.drop(loopOn(started.workspace));
    expect(gitCalls.at(-1)).toEqual(["/src/repo", `worktree remove --force ${started.workspace}`]);
    expect(present.has(started.workspace)).toBe(false);
    const before = gitCalls.length;
    await workspaces.drop(loopOn(started.workspace));
    expect(gitCalls).toHaveLength(before);
  });

  it("never throws from drop, whatever git does", async () => {
    const remove = vi.fn(async () => {
      throw new Error("git missing");
    });
    const { workspaces } = setup({
      worktree: {
        git: async (args) => (args[1] === "remove" ? remove() : { ok: true, stdout: `worktree ${WORKSPACE}` }),
        exists: () => true,
        isSymlink: () => false,
        realpath: (dir) => dir,
      },
    });
    const started = await workspaces.start(SPEC);
    if (typeof started === "string") throw new Error(started);
    await expect(workspaces.drop(loopOn(started.workspace))).resolves.toBeUndefined();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

describe("the worktree of a pull request that gets another reviewer", () => {
  const ids = (): SpawnIssueSession => {
    const names = ["rev-1", "rev-2"];
    return async (agent) => ({ sessionId: names.shift() ?? "", agent, seedRuns: true });
  };
  const by = (reviewer: string): ReviewLoop => ({ ...loopOn(WORKSPACE), reviewer });

  it("stays while anybody works in it, or may, and goes at the next chance", async () => {
    const requireNoAgentIn = vi.fn<(dir: string) => Promise<void>>().mockResolvedValue(undefined);
    const { workspaces, present } = setup({ requireNoAgentIn });
    await workspaces.start(SPEC);
    requireNoAgentIn.mockImplementationOnce(async (dir) => {
      // The clone is free: it is not the one to ask about.
      if (dir === WORKSPACE) throw worksAlready("s", "it");
    });
    await workspaces.drop(by("rev-1"));
    expect(present.has(WORKSPACE)).toBe(true);
    await workspaces.drop(by("rev-1"));
    expect(present.has(WORKSPACE)).toBe(false);
  });

  it("stays when a reviewer could not be started because somebody else had come", async () => {
    let isTaken = false;
    const { workspaces, present } = setup({
      spawn: async () => {
        isTaken = true;
        throw worksAlready("s", "it");
      },
      requireNoAgentIn: async (dir) => {
        if (isTaken && dir === WORKSPACE) throw worksAlready("s", "it");
      },
    });
    expect(await workspaces.start(SPEC)).toMatch(/could not start the reviewer: session s already works/);
    expect(present.has(WORKSPACE)).toBe(true);
  });

  /** What was not made to wait has had its chance to go on by then. */
  const asFarAsItGets = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

  /** Holds back the next git command of that kind; `go` lets it through, or fails it. */
  function heldGit(kind: string) {
    const inner = setup();
    const hold = { go: undefined as ((isOk: boolean) => void) | undefined, isOn: false };
    const git: ReviewWorkspaceDeps["worktree"]["git"] = async (args) => {
      if (hold.isOn && args.includes(kind)) {
        hold.isOn = false;
        const isOk = await new Promise<boolean>((resolve) => (hold.go = resolve));
        if (!isOk) return { ok: false, stdout: "" };
      }
      if (args[1] === "add") inner.present.add(args[4] ?? "");
      if (args[1] === "remove") inner.present.delete(args[3] ?? "");
      return { ok: true, stdout: `worktree ${WORKSPACE}` };
    };
    const worktree = { git, exists: (dir: string) => inner.present.has(dir), isSymlink: () => false, realpath: (dir: string) => dir };
    const inside = new Set<string>();
    const spawnNext = ids();
    // Only the second is asked about: the first one is closed before it is dropped.
    const spawn: SpawnIssueSession = async (...of) => {
      const next = await spawnNext(...of);
      if (next.sessionId === "rev-2") inside.add(next.sessionId);
      return next;
    };
    const requireNoAgentIn = async (): Promise<void> => {
      if (inside.size > 0) throw new Error("taken");
    };
    return { ...setup({ worktree, spawn, requireNoAgentIn }), present: inner.present, hold, inside };
  }

  it("is made anew for one that comes while it is being removed", async () => {
    const { workspaces, present, hold, inside } = heldGit("remove");
    await workspaces.start(SPEC);
    hold.isOn = true;
    const leaving = workspaces.drop(by("rev-1"));
    await vi.waitFor(() => expect(hold.go).toBeDefined());
    const starting = workspaces.start(SPEC);
    await asFarAsItGets();
    hold.go?.(true);
    await leaving;
    expect(await starting).toMatchObject({ session: "rev-2" });
    expect(present.has(WORKSPACE)).toBe(true);
    // It is still known as one that this server made.
    expect(await workspaces.move(by("rev-2"), NEXT, () => true)).toBeNull();
    inside.clear();
    await workspaces.drop(by("rev-2"));
    expect(present.has(WORKSPACE)).toBe(false);
  });

  it.each([
    ["stays for the next one, which was on its way", true],
    ["goes after all when the next one's head could not be fetched", false],
  ])("%s as the last one left", async (_what, canFetch) => {
    const { workspaces, present, hold } = heldGit("fetch");
    await workspaces.start(SPEC);
    hold.isOn = true;
    const starting = workspaces.start(SPEC);
    await vi.waitFor(() => expect(hold.go).toBeDefined());
    const leaving = workspaces.drop(by("rev-1"));
    await asFarAsItGets();
    hold.go?.(canFetch);
    await Promise.all([starting, leaving]);
    expect(present.has(WORKSPACE)).toBe(canFetch);
  });

  it("goes when the next one could not be started, though the last one left before that", async () => {
    const spawn = vi.fn<SpawnIssueSession>(async (agent) => ({ sessionId: "rev-1", agent, seedRuns: true }));
    const { workspaces, present } = setup({ spawn });
    await workspaces.start(SPEC);
    spawn.mockRejectedValue(new Error("no"));
    const [failed] = await Promise.all([workspaces.start(SPEC), workspaces.drop(by("rev-1"))]);
    expect(failed).toMatch(/could not start/);
    expect(present.has(WORKSPACE)).toBe(false);
  });
});

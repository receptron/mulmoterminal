// @vitest-environment node
// Starting work on an issue: what the seed says, and that a failed step stops rather than
// leaving half the work behind.
import { describe, it, expect, vi } from "vitest";
import { issueSeedPrompt, startIssueWork, type IssueDetail } from "../../../server/git/issue-work.js";
import { TERMINAL_AGENTS, type TerminalAgent } from "../../../common/sessionAgent";

const issue = (over: Partial<IssueDetail> = {}): IssueDetail => ({
  number: 1173,
  title: "Start from the issue row",
  body: "The list is read-only today.",
  ...over,
});

describe("issueSeedPrompt", () => {
  // The seed is TEXT THE AGENT READS, so a wrong link is not cosmetic — it sends the session to a
  // page that does not exist. Both halves were hardcoded to GitHub, which for a GitLab entry built
  // `https://github.com/gitlab.com/group/project/issues/N` (Codex review, #1257).
  it("links a GitLab issue to GitLab, under its /-/ path", () => {
    const seed = issueSeedPrompt("gitlab.com/group/project", issue());
    expect(seed).toContain("https://gitlab.com/group/project/-/issues/1173");
    expect(seed).not.toContain("github.com");
  });

  it("calls a GitLab issue a GitLab issue", () => {
    expect(issueSeedPrompt("gitlab.com/group/project", issue())).toContain("GitLab issue #1173");
  });

  it("keeps a nested GitLab group in the link", () => {
    expect(issueSeedPrompt("gitlab.com/group/sub/project", issue())).toContain("https://gitlab.com/group/sub/project/-/issues/1173");
  });

  // A GitHub entry is unchanged whichever way it is spelled.
  it.each([["acme/web"], ["github.com/acme/web"]])("links %s to github.com", (repo) => {
    const seed = issueSeedPrompt(repo, issue());
    expect(seed).toContain("https://github.com/acme/web/issues/1173");
    expect(seed).toContain("GitHub issue #1173");
  });

  it("names the issue and links it before quoting the body", () => {
    const seed = issueSeedPrompt("acme/web", issue());
    expect(seed).toContain("GitHub issue #1173: Start from the issue row");
    expect(seed).toContain("https://github.com/acme/web/issues/1173");
    expect(seed).toContain("The list is read-only today.");
    // The number has to be IN the text: the body alone does not say which issue this is, and the
    // agent needs it to comment, to read the discussion and to write the PR.
    expect(seed.indexOf("#1173")).toBeLessThan(seed.indexOf("The list is read-only"));
  });

  // An issue whose brief is entirely in its title is normal, and must not produce a seed with a
  // blank quoted section where the body would be.
  it("skips the body section when the issue has none", () => {
    const seed = issueSeedPrompt("acme/web", issue({ body: "   " }));
    expect(seed).toContain("GitHub issue #1173");
    expect(seed).not.toMatch(/\n\n\n/);
  });
});

describe("startIssueWork", () => {
  const spawnSeeded = vi.fn(async () => ({ sessionId: "session-1", agent: "claude" as const, seedRuns: false }));
  const deps = (over: Partial<Parameters<typeof startIssueWork>[3]> = {}) => {
    spawnSeeded.mockClear();
    return {
      fetchIssue: () => Promise.resolve(issue()),
      makeWorktree: () => Promise.resolve({ path: "/wt/1173-start", branch: "issue/1173-start" }),
      // No worktree for this issue yet, and nothing occupying one — the ordinary first start.
      findWorktree: () => Promise.resolve(null),
      occupancyOf: () => Promise.resolve({ isWorktree: true, session: null }),
      // Nobody else on their way into the directory. The real one is shared with every launch path.
      claim: () => ({ contended: false, release: () => {} }),
      spawnSeeded,
      ...over,
    };
  };

  // What the issue's worktree looks like when it is already there, and who is in it.
  const existing = { path: "/wt/1173-start", branch: "issue/1173-start" };
  const occupiedBy =
    (attached: boolean, agent: TerminalAgent = "claude") =>
    () =>
      Promise.resolve({ isWorktree: true, session: { id: "session-old", agent, attached } });

  it("reads the issue, cuts its worktree, and seeds the session in it", async () => {
    const result = await startIssueWork("acme/web", 1173, "/w/repo", deps());
    expect(result).toMatchObject({ ok: true, sessionId: "session-1", agent: "claude", worktree: "/wt/1173-start", branch: "issue/1173-start" });
    // The seed goes into the WORKTREE, not the clone it was cut from.
    expect(spawnSeeded).toHaveBeenCalledWith("/wt/1173-start", expect.stringContaining("GitHub issue #1173"), "issue/1173-start", issue().title);
  });

  it("passes the issue title to the worktree, so the branch reads as the work", async () => {
    const makeWorktree = vi.fn(() => Promise.resolve({ path: "/wt/x", branch: "issue/1173-x" }));
    await startIssueWork("acme/web", 1173, "/w/repo", deps({ makeWorktree }));
    expect(makeWorktree).toHaveBeenCalledWith("/w/repo", "Start from the issue row", 1173);
  });

  // Each failure stops BEFORE the next step: an unreadable issue must not cut a branch, and a
  // worktree that could not be created must not leave a session running in the wrong directory.
  it("does not cut a worktree when the issue cannot be read", async () => {
    const makeWorktree = vi.fn(() => Promise.resolve({ path: "/wt/x", branch: "b" }));
    const result = await startIssueWork("acme/web", 1173, "/w/repo", deps({ fetchIssue: () => Promise.resolve(null), makeWorktree }));
    expect(result).toMatchObject({ ok: false, reason: "issue-not-found" });
    expect(makeWorktree).not.toHaveBeenCalled();
    expect(spawnSeeded).not.toHaveBeenCalled();
  });

  it("does not spawn when the worktree could not be created", async () => {
    const result = await startIssueWork("acme/web", 1173, "/w/repo", deps({ makeWorktree: () => Promise.resolve(null) }));
    expect(result).toMatchObject({ ok: false, reason: "worktree-failed" });
    expect(spawnSeeded).not.toHaveBeenCalled();
  });

  // #2228. The spawn is async now (the group lookup, cursor's approval), so the new worktree is on
  // disk while its session does not exist yet — another launch aimed at it would find it free. The
  // same claim the existing-worktree path stakes has to cover the new one, for the whole spawn.
  describe("when the worktree is cut here", () => {
    it("holds the launch claim for the whole spawn, and releases it after", async () => {
      const events: string[] = [];
      const claim = vi.fn((dir: string) => {
        events.push(`claim:${dir}`);
        return { contended: false, release: () => events.push("release") };
      });
      const slowSpawn = vi.fn(async () => {
        events.push("spawn-start");
        await Promise.resolve();
        events.push("spawn-end");
        return { sessionId: "session-1", agent: "codex" as const, seedRuns: true };
      });
      const result = await startIssueWork("acme/web", 1173, "/w/repo", deps({ claim, spawnSeeded: slowSpawn }));
      expect(result).toMatchObject({ ok: true, outcome: "created", sessionId: "session-1" });
      expect(events).toEqual(["claim:/wt/1173-start", "spawn-start", "spawn-end", "release"]);
    });

    it("refuses when another launch is already on its way into the new worktree", async () => {
      const release = vi.fn();
      const result = await startIssueWork("acme/web", 1173, "/w/repo", deps({ claim: () => ({ contended: true, release }) }));
      expect(result).toMatchObject({ ok: false, reason: "worktree-busy", worktree: "/wt/1173-start" });
      expect(spawnSeeded).not.toHaveBeenCalled();
      expect(release).toHaveBeenCalled();
    });

    it("releases the claim when the spawn throws", async () => {
      const release = vi.fn();
      const failing = vi.fn(async () => {
        throw new Error("spawn failed");
      });
      await expect(startIssueWork("acme/web", 1173, "/w/repo", deps({ claim: () => ({ contended: false, release }), spawnSeeded: failing }))).rejects.toThrow(
        "spawn failed",
      );
      expect(release).toHaveBeenCalled();
    });
  });

  // #1219. Starting the same issue a second time used to cut `issue/1173-start-2`: two branches
  // claiming one issue, both carrying `Fixes #1173`, and nothing saying which one is the work.
  describe("when the issue already has a worktree here", () => {
    it("does not cut a second one, and seeds the session in the one that exists", async () => {
      const makeWorktree = vi.fn(() => Promise.resolve({ path: "/wt/1173-start-2", branch: "issue/1173-start-2" }));
      const result = await startIssueWork("acme/web", 1173, "/w/repo", deps({ makeWorktree, findWorktree: () => Promise.resolve(existing) }));
      expect(makeWorktree).not.toHaveBeenCalled();
      expect(result).toMatchObject({
        ok: true,
        outcome: "reused",
        sessionId: "session-1",
        agent: "claude",
        worktree: "/wt/1173-start",
        branch: "issue/1173-start",
      });
      expect(spawnSeeded).toHaveBeenCalledWith("/wt/1173-start", expect.stringContaining("GitHub issue #1173"), "issue/1173-start", issue().title);
    });

    // The worktree's own session IS the work. Opening it is what the launcher's resume row does,
    // and a second agent in one working tree is the thing #1207 forbids.
    it("opens the session already there instead of spawning another", async () => {
      const result = await startIssueWork("acme/web", 1173, "/w/repo", deps({ findWorktree: () => Promise.resolve(existing), occupancyOf: occupiedBy(false) }));
      expect(result).toMatchObject({ ok: true, outcome: "resumed", sessionId: "session-old", agent: "claude", worktree: "/wt/1173-start" });
      expect(spawnSeeded).not.toHaveBeenCalled();
    });

    // #2227. The session found there can be any agent, and the reply has to say which: a codex
    // session placed as Claude attaches on Claude's endpoint, which starts Claude in its place.
    it.each(TERMINAL_AGENTS)("names the %s session it resumed as that agent", async (agent) => {
      const result = await startIssueWork(
        "acme/web",
        1173,
        "/w/repo",
        deps({ findWorktree: () => Promise.resolve(existing), occupancyOf: occupiedBy(false, agent) }),
      );
      expect(result).toMatchObject({ ok: true, outcome: "resumed", sessionId: "session-old", agent });
    });

    // The spawner is what knows which agent it started; this module does not assume one.
    it("names the agent the spawner reports for a new session, created or reused", async () => {
      const codexSpawn = vi.fn(async () => ({ sessionId: "session-2", agent: "codex" as const, seedRuns: true }));
      const created = await startIssueWork("acme/web", 1173, "/w/repo", deps({ spawnSeeded: codexSpawn }));
      const reused = await startIssueWork("acme/web", 1173, "/w/repo", deps({ spawnSeeded: codexSpawn, findWorktree: () => Promise.resolve(existing) }));
      expect(created).toMatchObject({ outcome: "created", sessionId: "session-2", agent: "codex" });
      expect(reused).toMatchObject({ outcome: "reused", sessionId: "session-2", agent: "codex" });
    });

    it("refuses while somebody is holding that session, and says what to do about it", async () => {
      const result = await startIssueWork("acme/web", 1173, "/w/repo", deps({ findWorktree: () => Promise.resolve(existing), occupancyOf: occupiedBy(true) }));
      expect(result).toMatchObject({ ok: false, reason: "worktree-busy" });
      expect(result.detail).toMatch(/open in another terminal/);
      expect(spawnSeeded).not.toHaveBeenCalled();
    });

    // Codex, on this PR. The occupancy read is asynchronous, so a launch already on its way into
    // this worktree — a grid cell, a launcher row — is not visible to it yet: both would find the
    // tree free and both would spawn. The claim is the shared mechanism those paths already stake.
    it("refuses while another launch is already on its way into that worktree", async () => {
      const release = vi.fn();
      const occupancyOf = vi.fn(() => Promise.resolve({ isWorktree: true, session: null }));
      const result = await startIssueWork(
        "acme/web",
        1173,
        "/w/repo",
        deps({ findWorktree: () => Promise.resolve(existing), occupancyOf, claim: () => ({ contended: true, release }) }),
      );
      expect(result).toMatchObject({ ok: false, reason: "worktree-busy" });
      expect(spawnSeeded).not.toHaveBeenCalled();
      // Claimed BEFORE the read, or the race it exists for is still open.
      expect(occupancyOf).not.toHaveBeenCalled();
      expect(release).toHaveBeenCalled();
    });

    it("releases the claim whichever way it goes", async () => {
      const release = vi.fn();
      await startIssueWork("acme/web", 1173, "/w/repo", deps({ findWorktree: () => Promise.resolve(existing), claim: () => ({ contended: false, release }) }));
      expect(release).toHaveBeenCalled();
    });

    // A worktree git reports without a branch (detached) must not put `branch: undefined` on the
    // result: it crosses the phone's channel, which rejects the whole reply over one such key.
    it("leaves the branch out rather than sending an empty one", async () => {
      const result = await startIssueWork("acme/web", 1173, "/w/repo", deps({ findWorktree: () => Promise.resolve({ path: "/wt/x", branch: null }) }));
      expect(result.ok).toBe(true);
      expect(Object.keys(result)).not.toContain("branch");
    });
  });

  // The directory claim cannot cover this one: there is no directory yet. Two starts for one issue
  // — a second tab, the phone while the desktop is mid-start — would each look, each find nothing,
  // and each cut a tree, arriving at the very thing this change prevents by another road.
  describe("two starts for one issue at the same time", () => {
    it("cuts one worktree, and the second start finds it", async () => {
      const trees: { path: string; branch: string }[] = [];
      const makeWorktree = vi.fn(async () => {
        // A real `worktree add` takes long enough for the other start to get all the way here.
        await new Promise((resolve) => setTimeout(resolve, 5));
        const tree = { path: "/wt/1173-start", branch: "issue/1173-start" };
        trees.push(tree);
        return tree;
      });
      const findWorktree = vi.fn(async () => trees[0] ?? null);

      const [first, second] = await Promise.all([
        startIssueWork("acme/web", 1173, "/w/repo", deps({ makeWorktree, findWorktree })),
        startIssueWork("acme/web", 1173, "/w/repo", deps({ makeWorktree, findWorktree })),
      ]);

      expect(makeWorktree).toHaveBeenCalledTimes(1);
      expect(trees).toHaveLength(1);
      expect([first.outcome, second.outcome]).toEqual(["created", "reused"]);
    });

    it("does not serialize starts for different issues", async () => {
      let running = 0;
      let both = false;
      const makeWorktree = vi.fn(async () => {
        running += 1;
        both ||= running > 1;
        await new Promise((resolve) => setTimeout(resolve, 5));
        running -= 1;
        return { path: "/wt/x", branch: "issue/x" };
      });
      await Promise.all([
        startIssueWork("acme/web", 1173, "/w/repo", deps({ makeWorktree })),
        startIssueWork("acme/web", 1174, "/w/repo", deps({ makeWorktree })),
      ]);
      expect(both).toBe(true);
    });
  });
});

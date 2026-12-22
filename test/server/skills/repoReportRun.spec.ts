// @vitest-environment node
// One run of the bottleneck report (#4204): what the command line asks for, what is read, and what is handed back.
import { describe, expect, it } from "vitest";
import { askedFor } from "../../../server/skills/mulmoterminal-repo-report/arguments.mjs";
import { readPullRequests } from "../../../server/skills/mulmoterminal-repo-report/github.mjs";
import { report, type Readers } from "../../../server/skills/mulmoterminal-repo-report/report.mjs";
import { DAY, h, pr } from "../../helpers/repoReport";

describe("one run", () => {
  const asked = askedFor(["octo/hello", "--days", "4"], h(20));
  const files = ["src/a.ts"];
  const late = pr({ number: 4, createdAt: h(1), mergedAt: h(20), endAt: h(20), files });
  const readers = (over: Partial<Readers> = {}): Readers => ({
    readPullRequests: async ({ states }) => ({
      prs: states.includes("OPEN")
        ? [pr({ number: 2, endAt: null, mergedAt: null, files })]
        : [pr({ files }), pr({ number: 3, authorIsBot: true, files }), late],
      coveredSince: asked.since,
      notRead: states.includes("OPEN") ? 7 : 0,
    }),
    readConversations: async () => [],
    ...over,
  });

  it("prints and details the same PRs, open and finished, and what it did not read", async () => {
    const { figures, detail } = await report(asked, readers());
    expect(figures).toMatchObject({ prs: { measured: 3, merged: 1, byBotsLeftOut: 1 }, openPrsNotRead: 7, stoppedAtMax: false, conversations: null });
    expect(figures.coupling).toMatchObject({ prs: 1, pairs: [] });
    expect(detail.map(({ number }) => number).sort()).toEqual([1, 2, 4]);
  });

  it("asks GitHub for the named states, last updated first, and hands the named bots to both walks", async () => {
    const calls: string[][] = [];
    const gh = async (args: string[]): Promise<string> => {
      calls.push(args);
      return JSON.stringify({ data: { repository: { pullRequests: { totalCount: 0, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } } } });
    };
    const bots: unknown[] = [];
    const readThrough: Readers["readPullRequests"] = async (wanted) => {
      bots.push(wanted.bots);
      return readPullRequests({ ...wanted, gh });
    };
    const { figures } = await report({ ...asked, bots: ["ci-helper"] }, readers({ readPullRequests: readThrough }));
    expect(calls.map((args) => args.filter((arg) => arg.startsWith("states")))).toEqual([["states[]=MERGED", "states[]=CLOSED"], ["states[]=OPEN"]]);
    calls.forEach((args) => {
      expect(args[args.indexOf("--hostname") + 1]).toBe("github.com");
      expect(args.join(" ")).toContain("states:$states,orderBy:{field:UPDATED_AT,direction:DESC}");
    });
    expect([bots, figures]).toMatchObject([[["ci-helper"], ["ci-helper"]], { namedAsBots: ["ci-helper"] }]);
  });

  it("does not open the conversations when told not to", async () => {
    const readConversations = async (): Promise<never> => {
      throw new Error("read");
    };
    await expect(report(asked, readers({ readConversations }))).rejects.toThrow("read");
    await expect(report(askedFor(["octo/hello", "--no-conversations"], h(20)), readers({ readConversations }))).resolves.toBeDefined();
  });

  it("refuses to report on a period it never reached", async () => {
    const never: Readers["readPullRequests"] = async () => ({ prs: [], coveredSince: h(21), notRead: 0 });
    await expect(report(asked, readers({ readPullRequests: never }))).rejects.toThrow("--max");
  });

  it("tells the conversations where the period ends", async () => {
    const ends: unknown[] = [];
    const readConversations: Readers["readConversations"] = async (_repo, _since, options) => {
      ends.push(options?.until);
      return [];
    };
    await report(asked, readers({ readConversations }));
    expect(ends).toEqual([asked.until]);
  });

  it("tells the pull request reader whether the period ends now", async () => {
    const told: unknown[] = [];
    const readPullRequests: Readers["readPullRequests"] = async ({ isLive }) => {
      told.push(isLive);
      return { prs: [], coveredSince: asked.since, notRead: 0 };
    };
    await report({ ...asked, isLive: false }, readers({ readPullRequests }));
    expect(told).toEqual([false, false]);
  });

  it("stops the other reader when one fails", async () => {
    const signals: (AbortSignal | undefined)[] = [];
    const failing: Readers["readPullRequests"] = async ({ signal }) => {
      signals.push(signal);
      throw new Error("logged out");
    };
    await expect(report(asked, readers({ readPullRequests: failing }))).rejects.toThrow("logged out");
    expect(signals.map((signal) => signal?.aborted)).toEqual([true, true]);
  });
});

describe("the command line", () => {
  it("defaults to the last 30 days, and ends a named day at its end", () => {
    expect(askedFor(["octo/hello"], h(0))).toEqual({
      repo: "octo/hello",
      until: h(0),
      isLive: true,
      since: h(0) - 30 * DAY,
      max: 300,
      bots: [],
      conversations: true,
    });
    expect(askedFor(["octo/hello", "--until", "2026-05-10", "--days", "7"], h(0))).toMatchObject({ until: Date.parse("2026-05-11T00:00:00Z"), isLive: false });
    expect(askedFor(["octo/hello", "--until", "2030-01-01"], h(0)).until).toBe(h(0));
    expect(askedFor(["octo/hello", "--bot", "rust-log-analyzer", "--bot", "x[bot]"], h(0)).bots).toEqual(["rust-log-analyzer", "x[bot]"]);
  });

  it("refuses what it cannot mean", () => {
    [
      [],
      ["hello"],
      ["a/b", "c/d"],
      ["a/b;x"],
      ["a/b", "--days", "0"],
      ["a/b", "--bot", "x;y"],
      ["a/b", "--days", "x"],
      ["a/b", "--until", "soon"],
      ["a/b", "--until", "2026-13-01"],
      ["a/b", "--until", "2026-02-30"],
    ].forEach((argv) => expect(() => askedFor(argv, h(0))).toThrow());
  });
});

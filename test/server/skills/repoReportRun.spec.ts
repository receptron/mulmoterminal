// @vitest-environment node
// One run of the bottleneck report (#4204): what the command line asks for, what is read, and what is handed back.
import { describe, expect, it } from "vitest";
import { askedFor } from "../../../server/skills/mulmoterminal-repo-report/arguments.mjs";
import { readPullRequests } from "../../../server/skills/mulmoterminal-repo-report/github.mjs";
import { report, type Readers } from "../../../server/skills/mulmoterminal-repo-report/report.mjs";
import { DAY, h, pr } from "../../helpers/repoReport";

describe("the checks in the facts per PR, read from GitHub", () => {
  const list = (nodes: unknown[]): unknown => ({ totalCount: nodes.length, nodes });
  const iso = (hour: number): string => new Date(h(hour)).toISOString();
  const run = (name: string, over: object): unknown => ({
    __typename: "CheckRun",
    name,
    status: "QUEUED",
    conclusion: null,
    startedAt: null,
    completedAt: null,
    ...over,
  });
  const contexts = [
    run("queued", { checkSuite: { createdAt: iso(1) } }),
    run("dated", { startedAt: iso(3), checkSuite: { createdAt: iso(3) } }),
    run("undated", { status: "IN_PROGRESS" }),
    run("ran", { status: "COMPLETED", conclusion: "SUCCESS", startedAt: iso(1), completedAt: iso(2), checkSuite: { createdAt: iso(12) } }),
    { __typename: "StatusContext", context: "future", state: "PENDING", createdAt: iso(24) },
  ];
  const node = {
    ...{ number: 1, title: "x", isDraft: false, authorAssociation: "OWNER", additions: 1, deletions: 1, author: { __typename: "User", login: "ann" } },
    ...{ mergedBy: null, createdAt: iso(0), updatedAt: iso(9), mergedAt: null, closedAt: null, headRefOid: "c", baseRefOid: "b" },
    ...{ labels: list([]), closingIssuesReferences: list([]), files: list([]), reviews: list([]), comments: list([]), timelineItems: list([]) },
    commits: list([{ commit: { oid: "c", committedDate: iso(0), statusCheckRollup: { contexts: list(contexts) } } }]),
  };
  const slow = (ended: object): unknown => ({
    ...node,
    commits: list([{ commit: { oid: "c", committedDate: iso(0), statusCheckRollup: { contexts: list([run("slow", { startedAt: iso(0), ...ended })]) } } }]),
  });
  const answer =
    (nodes: unknown[]) =>
    async (args: string[]): Promise<string> =>
      page(args.includes("states[]=OPEN") ? nodes : []);
  const page = (nodes: unknown[]): string =>
    JSON.stringify({ data: { repository: { pullRequests: { totalCount: nodes.length, pageInfo: { hasNextPage: false, endCursor: null }, nodes } } } });
  const reported = async (nodes: unknown[], isLive: boolean) =>
    report(
      { repo: "a/b", since: h(0), until: h(10), isLive, bots: [], max: 9, conversations: false },
      {
        readPullRequests: async (wanted) => readPullRequests({ ...wanted, gh: answer(nodes) }),
        readConversations: async () => [],
        readReplacedLines: async () => ({ read: new Map(), problem: null }),
      },
    );
  const run10 = async (isLive: boolean) => reported([node], isLive);

  it("say a queued check has no start, and count it for no check", async () => {
    const { figures, detail } = await run10(true);
    expect(detail[0]?.lastCommit?.checks.slice(0, 3)).toEqual([
      { name: "queued", triggered: iso(1), start: null, end: null, result: "queued" },
      { name: "dated", triggered: iso(3), start: null, end: null, result: "queued" },
      { name: "undated", triggered: null, start: null, end: null, result: "queued" },
    ]);
    expect(figures.checks.map(({ name }) => name)).toEqual(["ran"]);
    expect(figures.openNow).toMatchObject([{ turn: "ci" }]);
  });

  it("hands on the branch tips the lines of a fix are looked up between", async () => {
    const fix = { ...node, title: "fix: x", mergedAt: iso(5), closedAt: iso(5) };
    const wanted: unknown[] = [];
    await report(
      { repo: "a/b", since: h(0), until: h(10), isLive: true, bots: [], max: 9, conversations: false },
      {
        readPullRequests: async (asked) => readPullRequests({ ...asked, gh: async (args) => page(args.includes("states[]=OPEN") ? [] : [fix]) }),
        readConversations: async () => [],
        readReplacedLines: async ({ prs }) => {
          wanted.push(...prs.map(({ baseId, headId }) => [baseId, headId]));
          return { read: new Map(), problem: null };
        },
      },
    );
    expect(wanted).toEqual([["b", "c"]]);
  });

  it("know nothing of a check without a date, nor of a later start of the workflow, in a past period", async () => {
    const { detail } = await run10(false);
    expect(detail[0]?.lastCommit?.checks.filter(({ name }) => name !== "dated")).toEqual([
      { name: "ran", triggered: null, start: iso(1), end: iso(2), result: "passed" },
    ]);
  });

  it("are the same for a past period whether a check waits, runs or has ended by today", async () => {
    const since = (conclusion: string): object => ({ status: "COMPLETED", conclusion, completedAt: iso(12) });
    const fates = [{ status: "QUEUED" }, { status: "IN_PROGRESS" }, since("SUCCESS"), since("CANCELLED")];
    const [first, ...others] = await Promise.all(fates.map(async (fate) => reported([slow(fate)], false)));
    others.forEach((other) => expect(other).toEqual(first));
    expect(first?.detail[0]?.lastCommit?.checks).toMatchObject([{ name: "slow", start: iso(0), result: "unfinished" }]);
    const live = await reported([slow({ status: "IN_PROGRESS" })], true);
    expect(live.figures.checks).toMatchObject([{ name: "slow", aloneHours: 10 }]);
  });
});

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
    readReplacedLines: async () => ({ read: new Map(), problem: null }),
    ...over,
  });

  it("prints and details the same PRs, open and finished, and what it did not read", async () => {
    const { figures, detail } = await report(asked, readers());
    expect(figures).toMatchObject({ prs: { measured: 3, merged: 1, byBotsLeftOut: 1 }, openPrsNotRead: 7, stoppedAtMax: false, conversations: null });
    expect(figures.coupling).toMatchObject({ prs: 1, pairs: [] });
    expect(detail.map(({ number }) => number).sort()).toEqual([1, 2, 4]);
  });

  it("looks up the lines of the fixes merged in the period, and reports them", async () => {
    const fix = pr({ number: 5, title: "fix: y", mergedAt: h(9), files });
    const readPullRequests: Readers["readPullRequests"] = async ({ states }) => ({
      prs: states.includes("OPEN")
        ? [pr({ number: 6, title: "fix: open", mergedAt: null, endAt: null })]
        : [pr({ files }), fix, { ...late, title: "fix: late" }],
      coveredSince: asked.since,
      notRead: 0,
    });
    const wanted: unknown[] = [];
    const readReplacedLines: Readers["readReplacedLines"] = async ({ repo, prs }) => {
      wanted.push([repo, prs.map(({ number }) => number)]);
      const writer = { number: 1, title: "feat: x", bugLabel: false, mergedAt: h(8) };
      return { read: new Map([[5, [{ path: "src/a.ts", text: "return one;", writer }]]]), problem: null };
    };
    const { figures } = await report(asked, readers({ readPullRequests, readReplacedLines }));
    expect(wanted).toEqual([["octo/hello", [5]]]);
    expect(figures.repairs).toMatchObject({ repairs: 1, afterRecentPr: 1, groups: [{ number: 1, repairs: 1, followedBy: [{ number: 5, after: 1 }] }] });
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
      expect(args.join(" ")).toContain("checkSuite{createdAt}");
      expect(args.join(" ")).toContain("headRefOid baseRefOid");
      expect(args.join(" ")).toContain("states:$states,orderBy:{field:UPDATED_AT,direction:DESC}");
    });
    expect([bots, figures]).toMatchObject([[["ci-helper"], ["ci-helper"]], { namedAsBots: ["ci-helper"] }]);
  });

  it("says what it could not see: a period cut short, and PRs with more than was read", async () => {
    const readThrough: Readers["readPullRequests"] = async ({ states }) => ({
      prs: states.includes("OPEN") ? [] : [pr({ cut: true }), pr({ number: 2 })],
      coveredSince: h(-5),
      notRead: 0,
    });
    const { figures, detail } = await report(asked, readers({ readPullRequests: readThrough }));
    expect(figures).toMatchObject({ stoppedAtMax: true, since: "2026-05-31T19:00:00.000Z", askedSince: "2026-05-28T20:00:00.000Z", prs: { cutShort: 1 } });
    expect(detail.map(({ number, incomplete }) => [number, incomplete])).toEqual([[1, true], [2, false]]); // prettier-ignore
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

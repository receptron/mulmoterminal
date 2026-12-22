// @vitest-environment node
// The bottleneck report's figures (#4204): the program computes them and the agent only explains them,
// so a wrong rule here is a confident wrong diagnosis.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { turnsOf, type Check, type EventKind, type PrEvent, type PullRequest, type Segment } from "../../../server/skills/mulmoterminal-repo-report/turns.mjs";
import { codeFiles, figuresOf, fixesAroundFeatures, isFix, toleratedChecks, wilsonLow } from "../../../server/skills/mulmoterminal-repo-report/figures.mjs";
import { pullRequestOf } from "../../../server/skills/mulmoterminal-repo-report/github.mjs";
import { conversationFigures, foldEntry, newConversation, readConversations } from "../../../server/skills/mulmoterminal-repo-report/conversations.mjs";
import { askedFor } from "../../../server/skills/mulmoterminal-repo-report/arguments.mjs";
import { seededRandom } from "../../helpers/seededRandom";

const HOUR = 3_600_000;
const MINUTE = 60_000;
const DAY = 24 * HOUR;
const T0 = Date.parse("2026-06-01T00:00:00Z");
const h = (hours: number): number => T0 + hours * HOUR;

const pr = (over: Partial<PullRequest> = {}): PullRequest => ({
  ...{ number: 1, title: "feat: x", isDraft: false, association: "OWNER", size: 10, cut: false, author: "ann", authorIsBot: false, mergedBy: "ann" },
  ...{ createdAt: h(0), updatedAt: h(10), mergedAt: h(10), endAt: h(10), bugLabel: false, files: [], events: [], commits: [] },
  ...over,
});
const event = (kind: EventKind, at: number, login: string, over: Partial<PrEvent> = {}): PrEvent => ({ kind, at, login, bot: false, target: null, ...over });
const check = (start: number, end: number, over: Partial<Check> = {}): Check => ({ name: "test", start, end, failed: false, passed: true, ...over });
const brief = (segments: Segment[]): string[] =>
  segments.map(({ from, to, turn, login }) => `${turn}:${login ?? "-"} ${String((from - T0) / HOUR)}-${String((to - T0) / HOUR)}`);
const turns = (over: Partial<PullRequest>, ignored?: Set<string>): string[] => brief(turnsOf(pr(over), h(100), ignored));

describe("whose turn it was", () => {
  it("is CI while the newest commit's checks run, then the merger's", () => {
    expect(turns({ commits: [{ at: h(0), checks: [check(h(0), h(1))] }] })).toEqual(["ci:- 0-1", "merge:ann 1-10"]);
  });

  it("covers the short waits between jobs and before the first one, but not a re-run hours later", () => {
    const checks = [check(h(0) + 2 * MINUTE, h(1)), check(h(1) + 4 * MINUTE, h(2)), check(h(6), h(7))];
    expect(turns({ commits: [{ at: h(0), checks }] })).toEqual(["ci:- 0-2", "merge:ann 2-6", "ci:- 6-7", "merge:ann 7-10"]);
  });

  it("goes to the author on a failure, until the push that follows it", () => {
    const commits = [
      { at: h(0), checks: [check(h(0), h(1), { failed: true, passed: false })] },
      { at: h(4), checks: [check(h(4), h(5))] },
    ];
    expect(turns({ commits })).toEqual(["ci:- 0-1", "author:ann 1-4", "ci:- 4-5", "merge:ann 5-10"]);
  });

  it("does not hold a PR on a check the caller says is ignored", () => {
    expect(turns({ commits: [{ at: h(0), checks: [check(h(0), h(1), { failed: true })] }] }, new Set(["test"]))).toEqual(["ci:- 0-1", "merge:ann 1-10"]);
  });

  it("moves between reviewer and author, and to the merger on approval", () => {
    const events = [
      event("requested", h(1), "ann", { target: "bob" }),
      event("changes", h(3), "bob"),
      event("comment", h(5), "ann"),
      event("approved", h(8), "bob"),
    ];
    expect(turns({ events })).toEqual(["merge:ann 0-1", "review:bob 1-3", "author:ann 3-5", "review:bob 5-8", "merge:ann 8-10"]);
  });

  it("keeps an approval through a later comment by the same reviewer", () => {
    const events = [event("approved", h(2), "bob"), event("comment", h(3), "bob"), event("comment", h(4), "ann")];
    expect(turns({ events })).toEqual(["merge:ann 0-10"]);
  });

  it("waits for a first look when the author cannot merge and nobody was asked", () => {
    expect(turns({ association: "CONTRIBUTOR" })).toEqual(["review:- 0-10"]);
  });

  it("does not let a bot move the turn", () => {
    expect(turns({ events: [event("changes", h(2), "coderabbitai", { bot: true })] })).toEqual(["merge:ann 0-10"]);
  });

  it("reads a draft from its events, including one opened as a draft", () => {
    expect(turns({ events: [event("ready", h(4), "ann")] })).toEqual(["draft:ann 0-4", "merge:ann 4-10"]);
    expect(turns({ isDraft: true, endAt: null, mergedAt: null })).toEqual(["draft:ann 0-100"]);
  });

  it("covers every PR from open to close exactly once, whatever happened in it", () => {
    const random = seededRandom(4204);
    const chance = (odds: number): boolean => random.fraction() < odds;
    const kinds: EventKind[] = ["approved", "changes", "comment", "dismissed", "ready", "drafted", "requested"];
    const anyHour = (): number => h(random.below(140) / 10 - 2);
    Array.from({ length: 2000 }).forEach(() => {
      const events = Array.from({ length: random.below(6) }, () =>
        event(random.pick(kinds), anyHour(), chance(0.5) ? "ann" : "bob", { target: chance(0.5) ? "bob" : null }),
      );
      const commits = Array.from({ length: random.below(4) }, () => {
        const start = anyHour();
        return { at: start, checks: [check(start, start + (random.fraction() + 0.01) * 3 * HOUR, { failed: chance(0.3) })] };
      });
      const segments = turnsOf(pr({ events, commits }), h(100));
      expect(segments[0]?.from).toBe(h(0));
      expect(segments.at(-1)?.to).toBe(h(10));
      segments.slice(1).forEach((segment, index) => expect(segment.from).toBe(segments[index]?.to));
      expect(segments.every((segment) => segment.to > segment.from)).toBe(true);
    });
  });
});

describe("the figures", () => {
  const window = { since: h(0), until: h(100) };

  it("counts one shared night once on the clock and once per PR in the sum", () => {
    const { merge } = figuresOf([pr({ number: 1 }), pr({ number: 2 })], window).waiting.byTurn;
    expect([merge.hours, merge.wallClockHours, merge.hoursInGapsOver4h]).toEqual([20, 10, 20]);
  });

  it("cuts the hours to the window, and still says how long an open PR has really waited", () => {
    const old = pr({ createdAt: h(-50), endAt: null, mergedAt: null, association: "NONE" });
    const figures = figuresOf([old], window);
    expect(figures.waiting.byTurn.review.hours).toBe(100);
    expect(figures.openNow).toMatchObject([{ number: 1, turn: "review", login: null, waitingHours: 150, openHours: 150 }]);
  });

  it("keeps finished work apart from what was left open", () => {
    const figures = figuresOf([pr(), pr({ number: 2, endAt: null, mergedAt: null })], window);
    expect([figures.waiting.openHours, figures.waitingOfMerged.openHours]).toEqual([110, 10]);
  });

  it("leaves out bots' own PRs and says how many", () => {
    expect(figuresOf([pr(), pr({ number: 2, authorIsBot: true })], window).prs).toMatchObject({ measured: 1, byBotsLeftOut: 1 });
  });

  it("answers for a repository with nothing in the window", () => {
    expect(figuresOf([], window)).toMatchObject({ prs: { measured: 0 }, bugs: { fixShare: null, files: [] }, openNow: [] });
  });

  it("names the check that finished last, not the one that ran longest elsewhere", () => {
    const commits = [{ at: h(0), checks: [check(h(0), h(1), { name: "slow" }), check(h(0.9), h(1.1), { name: "late" })] }];
    expect(figuresOf([pr({ commits })], window).checks.map(({ name, finishedLast }) => [name, finishedLast])).toEqual([
      ["late", 1],
      ["slow", 0],
    ]);
  });

  it("tolerates a check merged over repeatedly, not one that failed at a single merge", () => {
    const failing = (number: number, name: string): PullRequest => pr({ number, commits: [{ at: h(0), checks: [check(h(0), h(1), { name, failed: true })] }] });
    expect([...toleratedChecks([failing(1, "coverage"), failing(2, "coverage"), failing(3, "lint")])]).toEqual(["coverage"]);
  });
});

describe("where the bugs are", () => {
  it("takes a fix from the title or the bug label, not from a word inside", () => {
    expect(["fix: a", "Fix(ui): a", "bug: a", "Fix crash"].map((title) => isFix(pr({ title })))).toEqual([true, true, true, true]);
    expect(["feat: fix a", "prefix: a", "fixture: a"].map((title) => isFix(pr({ title })))).toEqual([false, false, false]);
    expect(isFix(pr({ title: "Handle null", bugLabel: true }))).toBe(true);
  });

  it("counts source files only", () => {
    const files = ["src/a.ts", "src/latest/b.go", "test/a.ts", "src/a.spec.ts", "docs/x.html", "yarn.lock", "README.md", "src/i18n/en.ts", "package.json"];
    expect(codeFiles(pr({ files }))).toEqual(["src/a.ts", "src/latest/b.go"]);
  });

  it("trusts a share more the more PRs it rests on", () => {
    expect(wilsonLow(12, 20)).toBeGreaterThan(wilsonLow(3, 5));
    expect(wilsonLow(2, 2)).toBeLessThan(0.5);
    expect([wilsonLow(0, 0), wilsonLow(0, 5)]).toEqual([0, 0]);
  });

  it("sets the fixes after a feature beside the ones before it, for features with both weeks in view", () => {
    const at = (day: number, title: string, number: number): PullRequest =>
      pr({ number, title, files: ["src/a.ts"], createdAt: T0 + day * DAY, mergedAt: T0 + day * DAY + HOUR, endAt: T0 + day * DAY + HOUR });
    const merged = [at(1, "feat: too early", 1), at(10, "feat: x", 2), at(12, "fix: x", 3), at(29, "feat: too late", 4)];
    expect(fixesAroundFeatures(merged, { since: T0, until: T0 + 30 * DAY })).toEqual({ features: 1, withFixInWeekAfter: 1, withFixInWeekBefore: 0 });
  });
});

describe("a pull request as GitHub sends it", () => {
  const list = (nodes: unknown[], totalCount = nodes.length): unknown => ({ totalCount, nodes });
  const node = (over: Record<string, unknown> = {}): unknown => ({
    ...{ number: 7, title: "t", isDraft: false, createdAt: "2026-06-01T00:00:00Z", updatedAt: "2026-06-01T02:00:00Z", mergedAt: null, closedAt: null },
    ...{ additions: 2, deletions: 3, authorAssociation: "NONE", author: null, mergedBy: null, labels: list([]), closingIssuesReferences: list([]) },
    ...{ files: list([{ path: "a.ts" }]), reviews: list([]), comments: list([]), timelineItems: list([]), commits: list([]) },
    ...over,
  });

  it("reads a deleted author, a PR without checks, and a file list GitHub could not give", () => {
    const commits = list([{ commit: { committedDate: "2026-06-01T00:00:00Z", statusCheckRollup: null } }]);
    expect(pullRequestOf(node({ commits, files: null }))).toMatchObject({ author: null, size: 5, files: [], commits: [{ at: T0, checks: [] }], endAt: null });
  });

  it("knows a bot by its type or its name", () => {
    const by = (login: string, type = "User"): boolean => pullRequestOf(node({ author: { login, __typename: type } })).authorIsBot;
    expect([by("dependabot", "Bot"), by("vue-bot"), by("renovate[bot]"), by("abbott"), by("robot")]).toEqual([true, true, true, false, false]);
  });

  it("says when a list was longer than what was read", () => {
    expect([pullRequestOf(node()).cut, pullRequestOf(node({ files: list([{ path: "a" }], 200) })).cut]).toEqual([false, true]);
  });

  it("takes the bug label from an issue it closes", () => {
    expect(pullRequestOf(node({ closingIssuesReferences: list([{ labels: list([{ name: "kind/bug" }]) }]) })).bugLabel).toBe(true);
  });
});

describe("the conversations layer", () => {
  const REPO = "octo/hello";
  const at = (hours: number): string => new Date(h(hours)).toISOString();
  const link = (hours: number, number = 1): unknown => ({ type: "pr-link", timestamp: at(hours), prNumber: number, prRepository: "Octo/Hello" });
  const says = (hours: number): unknown => ({ type: "assistant", timestamp: at(hours), message: { content: [{ type: "text", text: "done" }] } });
  const runs = (hours: number, id: string, command: string, background = false): unknown => ({
    ...{ type: "assistant", timestamp: at(hours) },
    message: { content: [{ type: "tool_use", id, name: "Bash", input: { command, run_in_background: background } }] },
  });
  const result = (hours: number, id: string): unknown => ({
    type: "user",
    timestamp: at(hours),
    message: { content: [{ type: "tool_result", tool_use_id: id }] },
  });
  const human = (hours: number, text: string, promptSource = "typed"): unknown => ({
    ...{ type: "user", timestamp: at(hours), origin: { kind: "human" }, promptSource },
    message: { content: text },
  });
  const window = { since: h(0), until: h(100) };
  const figures = (entries: unknown[]) =>
    conversationFigures([pr()], [entries.reduce<object>((conversation, entry) => foldEntry(conversation, entry, REPO), newConversation())], window);

  it("splits the open time into the person, CI and the rest", () => {
    const entries = [link(0), says(1), human(4, "merge it"), runs(4, "a", "gh pr checks 1 --watch"), result(6, "a")];
    expect(figures(entries)).toMatchObject({ prsMatched: 1, openHours: 10, waitingForPersonHours: 3, waitingForCiHours: 2, agentAndUnclassifiedHours: 5 });
  });

  it("does not blame the person for a message sent while a background task ran", () => {
    const answer = figures([link(0), runs(1, "a", "yarn test", true), result(1, "a"), human(1.5, "how is it going?")]);
    expect(answer).toMatchObject({ waitingForPersonHours: 0, replies: { count: 1, medianWaitMinutes: null } });
  });

  it("counts replies typed again and again, numbers aside, and accepted suggestions", () => {
    const entries = [
      link(0),
      ...[1, 2, 3].flatMap((n) => [says(n), human(n + 0.5, `merge #${String(n)}`, "suggestion_accepted")]),
      says(5),
      human(6, "a secret"),
    ];
    expect(figures(entries)?.replies).toMatchObject({ count: 4, acceptedSuggestions: 3, repeated: [{ text: "merge #N", count: 3 }] });
  });

  it("is absent when no conversation opened a measured PR", () => {
    expect(figures([says(1), human(2, "x")])).toBeNull();
    expect(figures([link(9), says(1)])).toBeNull();
  });

  describe("on disk", () => {
    let root: string;
    beforeEach(() => {
      root = mkdtempSync(path.join(tmpdir(), "mt-report-"));
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));
    const write = (folder: string, text: string): void => {
      mkdirSync(path.join(root, folder), { recursive: true });
      writeFileSync(path.join(root, folder, "a.jsonl"), text);
    };

    it("reads the repository's conversations past a damaged line, and no other's", async () => {
      write("-work", `${JSON.stringify(link(0))}\n{"broken\n${JSON.stringify(says(1))}\n${JSON.stringify(human(2, "go"))}\n`);
      write("-other", `${JSON.stringify({ ...(link(0) as object), prRepository: "octo/other" })}\n`);
      write("-private-tmp-probe", `${JSON.stringify(link(0))}\n`);
      const found = await readConversations(REPO, 0, root);
      expect(found).toHaveLength(1);
      expect(conversationFigures([pr()], found, window)).toMatchObject({ waitingForPersonHours: 1 });
    });

    it("finds none where Claude Code never ran", async () => {
      expect(await readConversations(REPO, 0, path.join(root, "missing"))).toEqual([]);
    });
  });
});

describe("the command line", () => {
  it("defaults to the last 30 days, and ends a named day at its end", () => {
    expect(askedFor(["octo/hello"], h(0))).toEqual({ repo: "octo/hello", until: h(0), since: h(0) - 30 * DAY, max: 300, conversations: true });
    expect(askedFor(["octo/hello", "--until", "2026-05-10", "--days", "7"], h(0)).until).toBe(Date.parse("2026-05-11T00:00:00Z"));
    expect(askedFor(["octo/hello", "--until", "2030-01-01"], h(0)).until).toBe(h(0));
  });

  it("refuses what it cannot mean", () => {
    [
      [],
      ["hello"],
      ["a/b", "c/d"],
      ["a/b;x"],
      ["a/b", "--days", "0"],
      ["a/b", "--days", "x"],
      ["a/b", "--until", "soon"],
      ["a/b", "--until", "2026-13-01"],
    ].forEach((argv) => expect(() => askedFor(argv, h(0))).toThrow());
  });
});

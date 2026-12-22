// @vitest-environment node
// The bottleneck report's figures (#4204): the program computes them and the agent only explains them,
// so a wrong rule here is a confident wrong diagnosis.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { turnsOf, type Check, type EventKind, type PrEvent, type PullRequest, type Segment } from "../../../server/skills/mulmoterminal-repo-report/turns.mjs";
import { codeFiles, figuresOf, fixesAroundFeatures, isFix, toleratedChecks, wilsonLow } from "../../../server/skills/mulmoterminal-repo-report/figures.mjs";
import { pullRequestOf, readPullRequests } from "../../../server/skills/mulmoterminal-repo-report/github.mjs";
import { conversationFigures, foldEntry, newConversation, readConversations } from "../../../server/skills/mulmoterminal-repo-report/conversations.mjs";
import { report, type Readers } from "../../../server/skills/mulmoterminal-repo-report/report.mjs";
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
const event = (kind: EventKind, at: number, login: string, over: Partial<PrEvent> = {}): PrEvent => ({
  kind,
  at,
  login,
  bot: false,
  target: null,
  team: false,
  review: null,
  ...over,
});
const check = (start: number, end: number, over: Partial<Check> = {}): Check => ({
  name: "test",
  start,
  end,
  failed: false,
  passed: true,
  running: false,
  ...over,
});
const brief = (segments: Segment[]): string[] =>
  segments.map(({ from, to, turn, login }) => `${turn}:${login ?? "-"} ${String((from - T0) / HOUR)}-${String((to - T0) / HOUR)}`);
const turns = (over: Partial<PullRequest>, ignored?: Set<string>): string[] => brief(turnsOf(pr(over), h(100), ignored));

describe("whose turn it was", () => {
  it("is CI while the newest commit's checks run, then the merger's", () => {
    expect(turns({ commits: [{ id: "c", at: h(0), checks: [check(h(0), h(1))] }] })).toEqual(["ci:- 0-1", "merge:ann 1-10"]);
  });

  it("covers the short waits between jobs and before the first one, but not a re-run hours later", () => {
    const checks = [check(h(0) + 2 * MINUTE, h(1)), check(h(1) + 4 * MINUTE, h(2)), check(h(6), h(7))];
    expect(turns({ commits: [{ id: "c", at: h(0), checks }] })).toEqual(["ci:- 0-2", "merge:ann 2-6", "ci:- 6-7", "merge:ann 7-10"]);
  });

  it("goes to the author on a failure, until the push that follows it", () => {
    const commits = [
      { id: "c", at: h(0), checks: [check(h(0), h(1), { failed: true, passed: false })] },
      { id: "d", at: h(4), checks: [check(h(4), h(5))] },
    ];
    expect(turns({ commits })).toEqual(["ci:- 0-1", "author:ann 1-4", "ci:- 4-5", "merge:ann 5-10"]);
  });

  it("does not hold a PR on a check the caller says is ignored", () => {
    expect(turns({ commits: [{ id: "c", at: h(0), checks: [check(h(0), h(1), { failed: true })] }] }, new Set(["test"]))).toEqual([
      "ci:- 0-1",
      "merge:ann 1-10",
    ]);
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

  it("is still CI while a check of the newest commit runs, and not for one a later commit replaced", () => {
    const running = { ...check(h(1), h(1)), end: null, passed: false, running: true };
    const open = { endAt: null, mergedAt: null };
    expect(turns({ ...open, commits: [{ id: "c", at: h(1), checks: [running] }] })).toEqual(["merge:ann 0-1", "ci:- 1-100"]);
    const commits = [
      { id: "c", at: h(1), checks: [running] },
      { id: "d", at: h(3), checks: [] },
    ];
    expect(turns({ ...open, commits })).toEqual(["merge:ann 0-1", "ci:- 1-3", "merge:ann 3-100"]);
  });

  it("lets a re-run that passed clear a failure, but not a job of the same name that ran beside it", () => {
    const failed = check(h(0), h(1), { failed: true, passed: false });
    const open = { endAt: null, mergedAt: null };
    const withPass = (pass: Check): string[] => turns({ ...open, commits: [{ id: "c", at: h(0), checks: [failed, pass] }] });
    expect(withPass(check(h(2), h(3)))).toEqual(["ci:- 0-1", "author:ann 1-2", "ci:- 2-3", "merge:ann 3-100"]);
    expect(withPass(check(h(0), h(2)))).toEqual(["ci:- 0-2", "author:ann 2-100"]);
  });

  it("forgives what the merged head failed on that head only", () => {
    const failing = (id: string, at: number) => ({ id, at: h(at), checks: [check(h(at), h(at + 1), { failed: true, passed: false })] });
    expect(turns({ commits: [failing("c", 0), failing("d", 4)] })).toEqual(["ci:- 0-1", "author:ann 1-4", "ci:- 4-5", "merge:ann 5-10"]);
  });

  it("waits for a reviewer asked after an approval, until the request is withdrawn or answered", () => {
    const asked = [event("approved", h(1), "bob"), event("requested", h(2), "ann", { target: "cat" })];
    expect(turns({ events: asked })).toEqual(["merge:ann 0-2", "review:cat 2-10"]);
    expect(turns({ events: [...asked, event("unrequested", h(4), "ann", { target: "cat" })] })).toEqual(["merge:ann 0-2", "review:cat 2-4", "merge:ann 4-10"]);
    expect(turns({ events: [...asked, event("approved", h(5), "cat")] })).toEqual(["merge:ann 0-2", "review:cat 2-5", "merge:ann 5-10"]);
    expect(turns({ events: [...asked, event("comment", h(5), "cat")] })).toEqual(["merge:ann 0-2", "review:cat 2-5", "author:ann 5-10"]);
  });

  it("takes anyone's verdict, but no comment, as a team's answer", () => {
    const asked = event("requested", h(1), "ann", { target: "core", team: true });
    expect(turns({ events: [asked, event("comment", h(2), "bob"), event("comment", h(3), "ann")] })).toEqual([
      "merge:ann 0-1",
      "review:core 1-2",
      "author:ann 2-3",
      "review:core 3-10",
    ]);
    expect(turns({ events: [asked, event("approved", h(2), "bob")] })).toEqual(["merge:ann 0-1", "review:core 1-2", "merge:ann 2-10"]);
  });

  it("drops a verdict when that review is dismissed, not a later one by the same reviewer", () => {
    const first = event("changes", h(1), "bob", { review: "r1" });
    const dismissed = event("dismissed", h(4), "bob", { review: "r1" });
    expect(turns({ events: [first, dismissed] })).toEqual(["merge:ann 0-1", "author:ann 1-4", "merge:ann 4-10"]);
    expect(turns({ events: [first, event("changes", h(3), "bob", { review: "r2" }), dismissed] })).toEqual(["merge:ann 0-1", "author:ann 1-10"]);
  });

  it("leaves out the time a PR was closed before it was reopened", () => {
    expect(turns({ events: [event("closed", h(1), "ann"), event("reopened", h(9), "ann"), event("closed", h(10), "ann")] })).toEqual([
      "merge:ann 0-1",
      "merge:ann 9-10",
    ]);
  });

  it("covers every PR from open to close exactly once, whatever happened in it", () => {
    const random = seededRandom(4204);
    const chance = (odds: number): boolean => random.fraction() < odds;
    const kinds: EventKind[] = ["approved", "changes", "comment", "dismissed", "ready", "drafted", "requested", "unrequested"];
    const anyHour = (): number => h(random.below(140) / 10 - 2);
    Array.from({ length: 2000 }).forEach(() => {
      const events = Array.from({ length: random.below(6) }, () =>
        event(random.pick(kinds), anyHour(), chance(0.5) ? "ann" : "bob", { target: chance(0.5) ? "bob" : null }),
      );
      const commits = Array.from({ length: random.below(4) }, () => {
        const start = anyHour();
        return { id: "c", at: start, checks: [check(start, start + (random.fraction() + 0.01) * 3 * HOUR, { failed: chance(0.3) })] };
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

  it("knows nothing of a past period's future: the merge, who merged, or how a check ended", () => {
    const commits = [{ id: "c", at: h(0), checks: [check(h(0), h(1), { failed: true, passed: false }), check(h(8), h(14), { name: "late", failed: true })] }];
    const figures = figuresOf([pr({ commits, mergedAt: h(12), endAt: h(12), mergedBy: "zoe" })], { since: h(-5), until: h(7) });
    expect(figures.openNow).toMatchObject([{ turn: "author", login: "ann", waitingHours: 6 }]);
    expect(figures).toMatchObject({ prs: { merged: 0 }, checks: [{ name: "test" }] });
    expect(figuresOf([pr({ endAt: h(20), mergedAt: h(20), mergedBy: "zoe" })], { since: h(-5), until: h(7) }).openNow).toMatchObject([{ login: "ann" }]);
  });

  it("puts a merge at the very end of a period in the next one only", () => {
    const merged = (since: number, until: number): number => figuresOf([pr()], { since: h(since), until: h(until) }).prs.merged;
    expect([merged(0, 10), merged(10, 20)]).toEqual([0, 1]);
  });

  it("measures open to merge without the time it was closed", () => {
    const events = [event("closed", h(1), "ann"), event("reopened", h(9), "ann")];
    expect(figuresOf([pr({ events })], window).openToMerge.medianHours).toBe(2);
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
    const commits = [{ id: "c", at: h(0), checks: [check(h(0), h(1), { name: "slow" }), check(h(0.9), h(1.1), { name: "late" })] }];
    expect(figuresOf([pr({ commits })], window).checks.map(({ name, finishedLast }) => [name, finishedLast])).toEqual([
      ["late", 1],
      ["slow", 0],
    ]);
  });

  it("counts a commit two PRs share once, and a check by when it finished", () => {
    const commits = [{ id: "c", at: h(0), checks: [check(h(0), h(2)), check(h(0), h(1), { name: "early" })] }];
    const names = figuresOf([pr({ commits }), pr({ number: 2, commits })], { since: h(1.5), until: h(100) }).checks;
    expect(names).toMatchObject([{ name: "test", runs: 1, finishedLast: 1 }]);
  });

  it("does not say a check kept a PR waiting when a newer commit had replaced its own", () => {
    const commits = [
      { id: "c", at: h(0), checks: [check(h(0), h(3))] },
      { id: "d", at: h(1), checks: [check(h(1), h(2), { name: "quick" })] },
    ];
    expect(figuresOf([pr({ commits })], window).checks.map(({ name, finishedLast }) => [name, finishedLast])).toEqual([
      ["quick", 1],
      ["test", 0],
    ]);
  });

  it("tolerates a check merged over repeatedly, not one that failed at a single merge", () => {
    const failing = (number: number, name: string): PullRequest =>
      pr({ number, commits: [{ id: `c${String(number)}`, at: h(0), checks: [check(h(0), h(1), { name, failed: true })] }] });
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
    const around = (fixDays: number[]) =>
      fixesAroundFeatures(
        [at(1, "feat: too early", 1), at(10, "feat: x", 2), at(29, "feat: too late", 4), ...fixDays.map((day, index) => at(day, "fix: x", 5 + index))],
        { since: T0, until: T0 + 30 * DAY },
      );
    expect(around([12])).toEqual({ features: 1, withFixInWeekAfter: 1, withFixInWeekBefore: 0 });
    expect(around([8])).toEqual({ features: 1, withFixInWeekAfter: 0, withFixInWeekBefore: 1 });
    expect(around([2, 18])).toEqual({ features: 1, withFixInWeekAfter: 0, withFixInWeekBefore: 0 });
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

  it("says so for checks, events and labels too, and a file list GitHub refused", () => {
    const checks = { totalCount: 90, nodes: [] };
    const commit = { oid: "c", committedDate: "2026-06-01T00:00:00Z", statusCheckRollup: { contexts: checks } };
    const cut = [
      { files: null },
      { labels: list([], 30) },
      { commits: list([{ commit }]) },
      { timelineItems: { nodes: [], pageInfo: { hasPreviousPage: true } } },
      { closingIssuesReferences: list([{ labels: list([], 30) }]) },
    ].map((over) => pullRequestOf(node(over)).cut);
    expect(cut).toEqual([true, true, true, true, true]);
  });

  it("dates a review when it was submitted, and keeps a dismissed one until it was dismissed", () => {
    const reviews = list([{ id: "r", state: "DISMISSED", submittedAt: "2026-06-05T00:00:00Z", author: { login: "bob" } }]);
    const dismissal = { __typename: "ReviewDismissedEvent", createdAt: "2026-06-07T00:00:00Z", previousReviewState: "CHANGES_REQUESTED", review: { id: "r" } };
    expect(pullRequestOf(node({ reviews, timelineItems: list([dismissal]) })).events).toMatchObject([
      { kind: "changes", login: "bob", at: T0 + 4 * DAY, review: "r" },
      { kind: "dismissed", login: "bob", at: T0 + 6 * DAY, review: "r" },
    ]);
  });

  it("puts the head last though its commit is dated before its parent", () => {
    const commit = (oid: string, day: string): unknown => ({ commit: { oid, committedDate: `2026-06-${day}T00:00:00Z`, statusCheckRollup: null } });
    const read = pullRequestOf(node({ headRefOid: "tip", commits: list([commit("tip", "02"), commit("parent", "03")]) }));
    expect(read.commits.map(({ id, at }) => [id, at])).toEqual([
      ["parent", T0 + 2 * DAY],
      ["tip", T0 + 2 * DAY],
    ]);
  });

  it("takes a started check as running, and a pending status or a run held for approval as not", () => {
    const run = (status: string): unknown => ({ __typename: "CheckRun", name: status, status, conclusion: null, startedAt: null, completedAt: null });
    const pending = { __typename: "StatusContext", context: "tide", state: "PENDING", createdAt: "2026-06-01T00:00:00Z" };
    const contexts = list([run("QUEUED"), run("IN_PROGRESS"), run("PENDING"), run("WAITING"), pending]);
    const commit = { oid: "c", committedDate: "2026-06-01T00:00:00Z", statusCheckRollup: { contexts } };
    expect(pullRequestOf(node({ commits: list([{ commit }]) })).commits[0]?.checks.map(({ running, end }) => [running, end])).toEqual([
      [true, null],
      [true, null],
      [true, null],
      [false, null],
      [false, null],
    ]);
  });

  it("takes the bug label from an issue it closes", () => {
    expect(pullRequestOf(node({ closingIssuesReferences: list([{ labels: list([{ name: "kind/bug" }]) }]) })).bugLabel).toBe(true);
  });
});

describe("reading a repository", () => {
  const list = (nodes: unknown[] = []): unknown => ({ totalCount: nodes.length, nodes });
  const iso = (at: number): string => new Date(at).toISOString();
  // PR n was updated and closed n hours before h(0), and opened an hour earlier.
  const closed = (n: number): unknown => ({
    ...{ number: n, title: "t", isDraft: false, createdAt: iso(h(-n - 1)), updatedAt: iso(h(-n)), mergedAt: null, closedAt: iso(h(-n)) },
    ...{ additions: 0, deletions: 0, authorAssociation: "NONE", author: null, mergedBy: null, labels: list(), closingIssuesReferences: list() },
    ...{ files: list(), reviews: list(), comments: list(), timelineItems: list(), commits: list() },
  });
  const sizeOf = (args: string[]): number => Number(args.find((arg) => arg.startsWith("size="))?.slice(5));
  const afterOf = (args: string[]): number => Number(args.find((arg) => arg.startsWith("after="))?.slice(6) ?? 0);
  const github =
    (total: number, sizes: number[] = []) =>
    async (args: string[]): Promise<string> => {
      const [from, size] = [afterOf(args), sizeOf(args)];
      sizes.push(size);
      const nodes = Array.from({ length: Math.min(size, total - from) }, (_, index) => closed(from + index + 1));
      const pageInfo = { hasNextPage: from + size < total, endCursor: String(from + size) };
      return JSON.stringify({ data: { repository: { pullRequests: { totalCount: total, pageInfo, nodes } } } });
    };
  const read = (over: Partial<Parameters<typeof readPullRequests>[0]>) =>
    readPullRequests({ repo: "octo/hello", states: ["CLOSED"], since: h(-1000), until: h(0), max: 300, gh: github(50), ...over });

  it("follows the pages to the end, each PR once", async () => {
    const { prs, coveredSince, notRead } = await read({});
    expect(prs.map(({ number }) => number)).toEqual(Array.from({ length: 50 }, (_, index) => index + 1));
    expect([coveredSince, notRead]).toEqual([h(-1000), 0]);
  });

  it("keeps no more than asked, and says from when it is complete and how many it left", async () => {
    expect(await read({ max: 23 })).toMatchObject({ prs: { length: 23 }, coveredSince: h(-23) + 1, notRead: 27 });
  });

  it("walks past PRs newer than a past period without counting them", async () => {
    const { prs } = await read({ until: h(-30), max: 10 });
    expect(prs.map(({ number }) => number)).toEqual([30, 31, 32, 33, 34, 35, 36, 37, 38, 39]);
  });

  it("stops looking for a period too far back, and reports it as not reached", async () => {
    const { prs, coveredSince } = await read({ until: h(-45), max: 5 });
    expect(prs).toEqual([]);
    expect(coveredSince).toBeGreaterThan(h(-45));
  });

  it("asks for less when a page is too much, and stays there", async () => {
    const sizes: number[] = [];
    const answer = github(30);
    const gh = async (args: string[]): Promise<string> => {
      sizes.push(sizeOf(args));
      if (sizeOf(args) > 10) throw new Error("gh: HTTP 502");
      return answer(args);
    };
    expect((await read({ gh })).prs).toHaveLength(30);
    expect(sizes).toEqual([20, 10, 10, 10]);
  });

  it("does not repeat a request that a smaller page cannot help", async () => {
    const sizes: number[] = [];
    const gh = async (args: string[]): Promise<string> => {
      sizes.push(sizeOf(args));
      throw new Error("API rate limit exceeded");
    };
    await expect(read({ gh })).rejects.toThrow("rate limit");
    expect(sizes).toEqual([20]);
  });
});

describe("one run", () => {
  const asked = askedFor(["octo/hello", "--days", "4"], h(20));
  const readers = (over: Partial<Readers> = {}): Readers => ({
    readPullRequests: async ({ states }) => ({
      prs: states.includes("OPEN") ? [pr({ number: 2, endAt: null, mergedAt: null })] : [pr(), pr({ number: 3, authorIsBot: true })],
      coveredSince: asked.since,
      notRead: states.includes("OPEN") ? 7 : 0,
    }),
    readConversations: async () => [],
    ...over,
  });

  it("prints and details the same PRs, open and finished, and what it did not read", async () => {
    const { figures, detail } = await report(asked, readers());
    expect(figures).toMatchObject({ prs: { measured: 2, merged: 1, byBotsLeftOut: 1 }, openPrsNotRead: 7, stoppedAtMax: false, conversations: null });
    expect(detail.map(({ number }) => number).sort()).toEqual([1, 2]);
  });

  it("does not open the conversations when told not to", async () => {
    const readConversations = async (): Promise<never> => {
      throw new Error("read");
    };
    await expect(report(asked, readers({ readConversations }))).rejects.toThrow("read");
    await expect(report({ ...asked, conversations: false }, readers({ readConversations }))).resolves.toBeDefined();
  });

  it("refuses to report on a period it never reached", async () => {
    const never: Readers["readPullRequests"] = async () => ({ prs: [], coveredSince: h(21), notRead: 0 });
    await expect(report(asked, readers({ readPullRequests: never }))).rejects.toThrow("--max");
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

  it("counts the person only after a background task that never reported has had its hour", () => {
    const answer = figures([link(0), runs(1, "a", "yarn test", true), result(1, "a"), human(9, "well?")]);
    expect(answer).toMatchObject({ waitingForPersonHours: 7, replies: { medianWaitMinutes: 420 } });
  });

  it("reports nothing typed outside the PR's life, and no line taken from a longer message", () => {
    const later = [11, 12, 13].flatMap((n) => [says(n), human(n + 0.5, "private")]);
    const headings = [1, 2, 3].flatMap((n) => [says(n), human(n + 0.5, `private heading\nbody ${String(n)}`)]);
    expect(figures([link(0), ...headings, ...later])?.replies).toMatchObject({ count: 3, repeated: [] });
  });

  it("does not count the person while the PR was closed", () => {
    const events = [event("closed", h(2), "ann"), event("reopened", h(8), "ann")];
    const conversation = [link(0), says(1), human(9, "go")].reduce<object>((folded, entry) => foldEntry(folded, entry, REPO), newConversation());
    expect(conversationFigures([pr({ events })], [conversation], window)).toMatchObject({ openHours: 4, waitingForPersonHours: 2 });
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
      const found = await readConversations(REPO, 0, { root });
      expect(found).toHaveLength(1);
      expect(conversationFigures([pr()], found, window)).toMatchObject({ waitingForPersonHours: 1 });
    });

    it("follows no link out of the folder", async () => {
      write("-work", "");
      const outside = path.join(root, "outside.jsonl");
      writeFileSync(outside, `${JSON.stringify(link(0))}\n`);
      symlinkSync(outside, path.join(root, "-work", "b.jsonl"));
      expect(await readConversations(REPO, 0, { root })).toEqual([]);
    });

    it("finds none where Claude Code never ran", async () => {
      expect(await readConversations(REPO, 0, { root: path.join(root, "missing") })).toEqual([]);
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
      ["a/b", "--until", "2026-02-30"],
    ].forEach((argv) => expect(() => askedFor(argv, h(0))).toThrow());
  });
});

// @vitest-environment node
// Which check a pull request waited for alone, the figure a CI speed-up is chosen by (#4206).
import { describe, expect, it } from "vitest";
import {
  aloneBy,
  groupOf,
  lastCommitOf,
  piecesOfCi,
  stretchesOfCi,
  type CiFigures,
  type CiPiece,
  type CiStretch,
} from "../../../server/skills/mulmoterminal-repo-report/ci.mjs";
import { figuresOf, type Figures } from "../../../server/skills/mulmoterminal-repo-report/figures.mjs";
import { pullRequestOf } from "../../../server/skills/mulmoterminal-repo-report/github.mjs";
import { asOf } from "../../../server/skills/mulmoterminal-repo-report/history.mjs";
import { report } from "../../../server/skills/mulmoterminal-repo-report/report.mjs";
import { turnsOf, type Check, type PullRequest, type Segment } from "../../../server/skills/mulmoterminal-repo-report/turns.mjs";
import { check, event, h, HOUR, MINUTE, pr } from "../../helpers/repoReport";
import { seededRandom } from "../../helpers/seededRandom";

const window = { since: h(0), until: h(100) };
const named = (name: string, start: number, end: number, over: Partial<Check> = {}): Check => check(h(start), h(end), { name, ...over });
const running = (name: string, start: number): Check => named(name, start, start, { end: null, passed: false, running: true });
const withChecks = (checks: Check[], over: Partial<PullRequest> = {}): PullRequest => pr({ commits: [{ id: "c", at: h(0), checks }], ...over });
const alone = (figures: Figures): Record<string, [number | null, number | null]> =>
  Object.fromEntries(figures.checks.map(({ name, aloneHours, alonePrs }) => [name, [aloneHours, alonePrs]]));
const aloneOf = (prs: PullRequest[], over: Partial<typeof window> = {}): Record<string, [number | null, number | null]> =>
  alone(figuresOf(prs, { ...window, ...over }));

describe("the time a check alone kept pull requests waiting", () => {
  it("is what is left once every other check has finished, not the length of the last one", () => {
    expect(aloneOf([withChecks([named("slow", 0, 3), named("next", 0, 2.5)])])).toEqual({ slow: [0.5, 1], next: [0, 0] });
  });

  it("counts a job that runs alone before others start as well as after them", () => {
    expect(aloneOf([withChecks([named("setup", 0, 1), named("test", 1, 3), named("lint", 1, 2)])])).toEqual({ setup: [1, 1], test: [1, 1], lint: [0, 0] });
  });

  it("puts the check with the most of it first, even above one that finished last more often", () => {
    const often = [2, 3].map((number) =>
      pr({ number, commits: [{ id: `o${String(number)}`, at: h(0), checks: [named("often", 0, 1.1), named("other", 0, 1)] }] }),
    );
    const { checks } = figuresOf([withChecks([named("long", 0, 4), named("other", 0, 1)]), ...often], window);
    expect(checks.map(({ name, finishedLast }) => [name, finishedLast])).toEqual([
      ["long", 1],
      ["often", 2],
      ["other", 0],
    ]);
  });

  it("leaves out the time outside the CI turn: closed, a draft, or before it was opened", () => {
    const checks = [named("test", 0, 2)];
    expect(aloneOf([withChecks(checks, { createdAt: h(1) })])).toEqual({ test: [1, 1] });
    expect(aloneOf([withChecks(checks, { isDraft: true })])).toEqual({ test: [0, 0] });
    expect(aloneOf([withChecks(checks, { events: [event("closed", h(0.5), "ann"), event("reopened", h(1.5), "ann")] })])).toEqual({ test: [1, 1] });
  });

  it("leaves out the gaps between jobs, when nothing was running", () => {
    const later = check(h(1) + 3 * MINUTE, h(2), { name: "b" });
    const [entry] = piecesOfCi([{ pr: withChecks([named("a", 0, 1), later]), segments: [{ from: h(0), to: h(2), turn: "ci", login: null }] }], h(100)).filter(
      ({ names }) => names.length === 0,
    );
    expect(entry?.ms).toBe(3 * MINUTE);
    expect(aloneBy([{ number: 1, ms: 5, names: [], isUnsure: false }], (name) => name).size).toBe(0);
  });

  it("looks at the newest commit of each moment only", () => {
    const commits = [
      { id: "c", at: h(0), checks: [named("old", 0, 5)] },
      { id: "d", at: h(1), checks: [named("new", 1, 3)] },
    ];
    expect(aloneOf([pr({ commits })])).toEqual({ new: [2, 1], old: [1, 1] });
  });

  it("adds a re-run of the same name, and counts two at once as that name alone", () => {
    expect(aloneOf([withChecks([named("test", 0, 1), named("test", 4, 6)])])).toEqual({ test: [3, 1] });
    expect(aloneOf([withChecks([named("test", 0, 1), named("test", 0, 2)])])).toEqual({ test: [2, 1] });
  });

  it("counts a commit two stacked PRs share once for each of them, as their hours are", () => {
    const stacked = [withChecks([named("test", 0, 2)]), withChecks([named("test", 0, 2)], { number: 2 })];
    expect(figuresOf(stacked, window)).toMatchObject({ checks: [{ runs: 1, aloneHours: 4, alonePrs: 2 }], waiting: { byTurn: { ci: { hours: 4 } } } });
  });

  it("ignores a check that never said when it started, and one that ended before it started", () => {
    expect(aloneOf([withChecks([named("test", 0, 2), named("status", 0, 1.5, { start: null }), named("skipped", 1.5, 1.4)])])).toMatchObject({ test: [2, 1] });
  });

  it("keeps what was measured of a check that shares its name with a status", () => {
    const status = named("test", 0, 1, { start: null });
    const open = withChecks([status, running("test", 0)], { mergedAt: null, endAt: null });
    expect(figuresOf([open], { since: h(0), until: h(2) }).checks).toMatchObject([{ aloneHours: 2, alonePrs: 1, finishedLast: null }]);
    const cancelled = named("test", 0, 1, { cancelled: true, passed: false });
    expect(figuresOf([withChecks([status, cancelled])], window).checks).toMatchObject([{ aloneHours: null, alonePrs: null, finishedLast: 1 }]);
    expect(figuresOf([withChecks([status])], window).checks).toMatchObject([{ aloneHours: null, alonePrs: null, finishedLast: null }]);
  });

  it("shows a check still running at the end of the window, though it has no finished run", () => {
    const open = withChecks([named("quick", 0, 1), running("stuck", 0)], { mergedAt: null, endAt: null });
    const { checks } = figuresOf([open], { since: h(0), until: h(7) });
    expect(checks[0]).toEqual({
      name: "stuck",
      runs: 0,
      failureShare: null,
      aloneHours: 6,
      alonePrs: 1,
      finishedLast: 0,
      medianMinutes: null,
      p90Minutes: null,
      medianMinutesToStart: null,
      p90MinutesToStart: null,
    });
  });

  it("is cut to the window, and does not know how a past period went on", () => {
    const checks = [named("slow", 0, 6), named("next", 0, 4)];
    expect(aloneOf([withChecks(checks)], { since: h(5) })).toMatchObject({ slow: [1, 1] });
    // At h(3) both were still running, whichever would finish first.
    expect(aloneOf([withChecks(checks)], { until: h(3) })).toEqual({});
    // At h(5) slow may still have turned out to be cancelled without ever having had a runner.
    expect(aloneOf([withChecks(checks)], { until: h(5) })).toEqual({ next: [0, 0] });
    const known = asOf(withChecks([...checks, running("live", 4)]), h(5));
    expect(lastCommitOf(known)?.checks.map(({ result }) => result)).toEqual(["unfinished", "passed", "running"]);
  });
});

describe("matrix jobs", () => {
  it("are one group by the name before the last brackets", () => {
    const names = ["test (ubuntu, 1)", "ci (a) / test (b)", "test (3.12 (dev))", "test", "(odd)", "broken)", "a (b) c"];
    expect(names.map(groupOf)).toEqual(["test", "ci (a) / test", "test", null, null, null, null]);
  });

  it("are alone together while only they run, and only a real group is listed", () => {
    const checks = [named("test (1)", 0, 3), named("test (2)", 0, 3), named("lint", 0, 1), named("build", 0, 1), named("docs (en)", 0, 1)];
    const figures = figuresOf([withChecks(checks)], window);
    expect(alone(figures)).toMatchObject({ "test (1)": [0, 0], "test (2)": [0, 0] });
    expect(figures.ci.groups).toEqual([{ name: "test", checks: 2, aloneHours: 2, alonePrs: 1 }]);
  });

  it("come with the longest alone first, and a group whose name is quoted is not a job", () => {
    const quoted = [named("test", 0, 1), named('["test"] (1)', 0, 1), named('["test"] (2)', 0, 1)];
    const { groups } = figuresOf([withChecks([...quoted, named("build (1)", 1, 3), named("build (2)", 1, 3)])], window).ci;
    expect(groups.map(({ name, aloneHours }) => [name, aloneHours])).toEqual([
      ["build", 2],
      ['["test"]', 0],
    ]);
  });
});

describe("a matrix over several PRs", () => {
  it("adds their hours and counts each PR", () => {
    const prs = [1, 2].map((number) =>
      pr({ number, commits: [{ id: `m${String(number)}`, at: h(0), checks: [named("test (1)", 0, number), named("test (2)", 0, number)] }] }),
    );
    expect(figuresOf(prs, window).ci.groups).toEqual([{ name: "test", checks: 2, aloneHours: 3, alonePrs: 2 }]);
  });
});

describe("a job named like a matrix", () => {
  it("is not one of its members, and does not make a group of one", () => {
    const members = [named("test (1)", 1, 2), named("test (2)", 1, 2)];
    expect(figuresOf([withChecks([named("test", 0, 1), ...members])], window).ci.groups).toEqual([{ name: "test", checks: 2, aloneHours: 1, alonePrs: 1 }]);
    expect(figuresOf([withChecks([named("test", 0, 2), ...members])], window).ci.groups).toMatchObject([{ aloneHours: 0 }]);
    expect(figuresOf([withChecks([named("test", 0, 1), named("test (1)", 1, 2)])], window).ci.groups).toEqual([]);
    const lookalikes = [
      ["test", "job test"],
      ["group test", "test"],
    ];
    const groupsOf = (alone: string, matrix: string): unknown =>
      figuresOf([withChecks([alone, `${matrix} (1)`, `${matrix} (2)`].map((name) => named(name, 0, 1)))], window).ci.groups;
    expect(lookalikes.map(([alone = "", matrix = ""]) => groupsOf(alone, matrix))).toMatchObject([[{ aloneHours: 0 }], [{ aloneHours: 0 }]]);
  });
});

describe("cancelled runs", () => {
  const cancelled = { passed: false, cancelled: true };

  it("give no check time alone, nor the check beside them, and are not taken for the one that was waited for", () => {
    const figures = figuresOf([withChecks([named("lint", 0, 2), named("test", 1, 4, cancelled)])], window);
    expect(alone(figures)).toMatchObject({ lint: [1, 1], test: [0, 0] });
    expect(figures.ci.hours).toMatchObject({ whileLastToFinishRan: 0, replacedOrUnfinished: 4 });
    const early = figuresOf([withChecks([named("lint", 0, 1, cancelled), named("test", 0, 4)])], window);
    expect(early.ci.hours).toMatchObject({ whileLastToFinishRan: 4, replacedOrUnfinished: 0 });
  });

  it("are counted with their minutes, once per commit, and change no other figure of the check", () => {
    const checks = [
      named("test", 0, 1),
      named("test", 2, 2.5, cancelled),
      named("test", 3, 3, { ...cancelled, start: null }),
      named("neutral", 0, 1, { passed: false }),
    ];
    const { ci, checks: rows } = figuresOf([withChecks(checks), withChecks(checks, { number: 2 })], window);
    expect(ci.cancelled).toEqual({ runs: 2, minutes: 30 });
    expect(rows).toMatchObject([
      { name: "test", runs: 1, failureShare: 0, medianMinutes: 60 },
      { name: "neutral", runs: 1, failureShare: null },
    ]);
  });

  it("belong to the period they ended in", () => {
    const runs = (since: number, until: number): number =>
      figuresOf([withChecks([named("test", 1, 5, cancelled)])], { since: h(since), until: h(until) }).ci.cancelled.runs;
    expect([runs(0, 4), runs(0, 5), runs(0, 6), runs(5, 9), runs(6, 9)]).toEqual([0, 0, 1, 1, 0]);
  });

  it("are read from what GitHub concluded", () => {
    const list = (nodes: unknown[]): unknown => ({ totalCount: nodes.length, nodes });
    const run = (conclusion: string): unknown => ({ __typename: "CheckRun", name: conclusion, status: "COMPLETED", conclusion });
    const contexts = list([run("CANCELLED"), run("SUCCESS"), run("SKIPPED"), { __typename: "StatusContext", context: "s", state: "FAILURE" }]);
    const node = {
      ...{ labels: list([]), closingIssuesReferences: list([]), files: list([]), reviews: list([]), comments: list([]), timelineItems: list([]) },
      commits: list([{ commit: { oid: "c", committedDate: "2026-06-01T00:00:00Z", statusCheckRollup: { contexts } } }]),
    };
    expect(pullRequestOf(node).commits[0]?.checks.map((one) => one.cancelled)).toEqual([true, false, false, false]);
  });
});

describe("the time before a check started", () => {
  const setOff = (over: Partial<Check>): Check => named("test", 2, 3, { triggered: h(0), ...over });
  const waited = (checks: Check[]): unknown => figuresOf([withChecks(checks)], window).ci.medianMinutesToStart;

  it("counts from when its workflow was set off, not from the commit", () => {
    expect(waited([setOff({})])).toBe(120);
    expect(waited([setOff({ triggered: h(1.5) })])).toBe(30);
    expect(figuresOf([withChecks([setOff({})])], window).checks).toMatchObject([{ medianMinutesToStart: 120, p90MinutesToStart: 120 }]);
    const starts = [1, 2, 3, 4, 5, 6, 7, 8, 30, 50].map((late) => setOff({ start: h(2) + late * MINUTE, triggered: h(2) }));
    expect(figuresOf([withChecks(starts)], window).ci).toMatchObject({ medianMinutesToStart: 5, p90MinutesToStart: 30 });
    const rows = figuresOf([withChecks([...starts, setOff({ name: "other", triggered: h(1) })])], window).checks;
    expect(rows.map((row) => [row.name, row.medianMinutesToStart, row.p90MinutesToStart]).sort()).toEqual([
      ["other", 60, 60],
      ["test", 5, 30],
    ]);
  });

  it("does not take a skipped job, a status, or a run cancelled before it had a runner for one that started at once", () => {
    expect(waited([setOff({ end: h(2), passed: false }), setOff({ triggered: null }), named("test", 0, 3, { cancelled: true, passed: false })])).toBeNull();
    expect(waited([setOff({ triggered: h(2.5) })])).toBe(0);
    expect(waited([setOff({ end: h(2) })])).toBe(120);
  });

  it("is read from the check suite in the same answer", () => {
    const list = (nodes: unknown[]): unknown => ({ totalCount: nodes.length, nodes });
    const run = { __typename: "CheckRun", name: "a", status: "COMPLETED", conclusion: "SUCCESS", checkSuite: { createdAt: "2026-06-01T01:00:00Z" } };
    const contexts = list([run, { __typename: "StatusContext", context: "s", state: "SUCCESS" }]);
    const node = {
      ...{ labels: list([]), closingIssuesReferences: list([]), files: list([]), reviews: list([]), comments: list([]), timelineItems: list([]) },
      commits: list([{ commit: { oid: "c", committedDate: "2026-06-01T00:00:00Z", statusCheckRollup: { contexts } } }]),
    };
    expect(pullRequestOf(node).commits[0]?.checks.map(({ triggered }) => triggered)).toEqual([h(1), null]);
  });
});

describe("what the CI turn was spent on", () => {
  const hoursOf = (prs: PullRequest[], over: Partial<typeof window> = {}): CiFigures["hours"] => figuresOf(prs, { ...window, ...over }).ci.hours;
  const spent = (before: number, idle: number, ran: number, other: number): CiFigures["hours"] => ({
    ...{ beforeLastToFinishStarted: before, ofThatNothingRunning: idle, whileLastToFinishRan: ran, replacedOrUnfinished: other },
  });

  it("splits at the start of the check that finished last, and says when nothing at all ran before it", () => {
    expect(hoursOf([withChecks([named("quick", 0, 1), named("late", 2, 5), named("other", 1, 3)])])).toEqual(spent(2, 0, 3, 0));
    const soon = check(h(0) + 3 * MINUTE, h(2), { name: "late" });
    expect(hoursOf([withChecks([soon])])).toEqual(spent(0.1, 0.1, 2, 0));
  });

  it("does not take a skipped job at the end for the check that was waited for", () => {
    expect(hoursOf([withChecks([named("test", 0, 2), named("report", 2, 2)])])).toEqual(spent(0, 0, 2, 0));
  });

  it("keeps apart the time a newer commit replaced, and what was still running when the turn stopped", () => {
    const commits = [
      { id: "c", at: h(0), checks: [named("test", 0, 5)] },
      { id: "d", at: h(1), checks: [named("test", 1, 3)] },
    ];
    expect(hoursOf([pr({ commits })])).toEqual(spent(0, 0, 2, 1));
    const betweenJobs = { id: "c", at: h(0), checks: [named("first", 0, 0.98), named("second", 1.02, 5)] };
    expect(hoursOf([pr({ commits: [betweenJobs, ...commits.slice(1)] })])).toEqual(spent(0, 0, 2, 1));
    const joined = [named("first", 0, 9.98), named("second", 10.02, 11)];
    expect(hoursOf([withChecks(joined)])).toEqual(spent(0, 0, 0, 10));
    expect(hoursOf([withChecks([named("quick", 0, 1), named("slow", 0, 20)])])).toEqual(spent(0, 0, 0, 10));
    expect(hoursOf([withChecks([named("quick", 0, 1), named("slow", 0, 5)])], { until: h(4) })).toEqual(spent(0, 0, 0, 4));
  });
});

describe("a merge while a check ran", () => {
  const merged = (checks: Check[], since = 0): number => figuresOf([withChecks(checks)], { since: h(since), until: h(100) }).ci.mergedWithUnfinishedChecks;

  it("is counted, and one before or after every run is not", () => {
    expect(
      [named("test", 0, 10), named("test", 9, 11), named("test", 11, 12), named("test", 9, 11, { cancelled: true, passed: false })].map((one) => merged([one])),
    ).toEqual([0, 1, 0, 1]);
  });

  it("is not seen for a check that only started later, though it waited since before", () => {
    const notBegun = [named("test", 10.2, 11, { triggered: h(9) }), named("test", 10, 11), { ...running("test", 9), queued: true }];
    expect(notBegun.map((one) => merged([one]))).toEqual([0, 0, 0]);
  });

  it("belongs to the period of the merge, from its first instant", () => {
    expect([10, 10.5].map((since) => merged([named("test", 9, 11)], since))).toEqual([1, 0]);
  });
});

describe("the last commit in the facts per PR", () => {
  it("gives each check's times and how it ended", () => {
    const checks = [
      named("a", 0, 1),
      named("b", 0, 1, { failed: true, passed: false }),
      named("c", 0, 1, { cancelled: true, passed: false }),
      running("d", 0),
      named("e", 0, 0, { passed: false }),
      named("f", 0, 1, { running: true }),
    ];
    const commits = [
      { id: "old", at: h(0), checks: [] },
      { id: "new", at: h(1), checks },
    ];
    expect(lastCommitOf(pr({ commits }))).toMatchObject({ id: "new", at: h(1) });
    expect(lastCommitOf(pr({ commits }))?.checks.map(({ result }) => result)).toEqual(["passed", "failed", "cancelled", "running", null, "passed"]);
    expect(lastCommitOf(pr())).toBeNull();
  });

  it("is written with dates, for a repository without checks too", async () => {
    const asked = { repo: "a/b", ...window, isLive: true, bots: [], max: 9, conversations: false };
    const prs = [withChecks([named("test", 0, 1)]), pr({ number: 2 })];
    const readPullRequests = async ({ states }: { states: string[] }) => ({ prs: states.includes("OPEN") ? [] : prs, coveredSince: h(0), notRead: 0 });
    const { detail } = await report(asked, {
      readPullRequests,
      readConversations: async () => [],
      readReplacedLines: async () => ({ read: new Map(), problem: null }),
    });
    const [started, ended] = [h(0), h(1)].map((moment) => new Date(moment).toISOString());
    expect(detail.map(({ lastCommit }) => lastCommit)).toEqual([
      { id: "c", at: started, checks: [{ name: "test", triggered: started, start: started, end: ended, result: "passed" }] },
      null,
    ]);
  });
});

const minutesOfCi = (segments: readonly Segment[]): number[] =>
  segments.filter(({ turn }) => turn === "ci").flatMap(({ from, to }) => Array.from({ length: Math.ceil((to - from) / MINUTE) }, (_, n) => from + n * MINUTE));

/** The one name known to run on the newest commit of that moment, worked out from the PR as GitHub has it now. */
function onlyNameAt({ commits }: PullRequest, moment: number, until: number): string | undefined {
  const known = commits.filter((commit) => commit.at <= moment);
  const newest = Math.max(...known.map((commit) => commit.at));
  const checks = known.findLast((commit) => commit.at === newest)?.checks ?? [];
  const going = checks.filter(({ start, end, running: isRunning }) => start !== null && start <= moment && (isRunning || (end !== null && end > moment)));
  if (going.some(({ cancelled, end }) => cancelled || (end !== null && end >= until))) return undefined;
  const names = new Set(going.map(({ name }) => name));
  return names.size === 1 ? [...names][0] : undefined;
}

const namesByMinute = (one: PullRequest, segments: readonly Segment[], until: number): (string | undefined)[] =>
  minutesOfCi(segments).map((moment) => onlyNameAt(one, moment, until));
const countOf = (names: readonly (string | undefined)[], wanted: string): number => names.filter((name) => name === wanted).length;

/** The same PR up to `until`, and every check that ended later failing an hour after it instead. */
function withAnotherFuture(one: PullRequest, until: number): PullRequest {
  const endedLater = (known: Check): Check =>
    known.end !== null && known.end >= until ? { ...known, end: until + HOUR, failed: true, passed: false, cancelled: false } : known;
  const commits = one.commits
    .filter((commit) => commit.at < until)
    .map((commit) => ({ ...commit, checks: commit.checks.filter(({ start, end }) => (start ?? end ?? commit.at) < until).map(endedLater) }));
  return { ...one, commits };
}

describe("over generated pull requests", () => {
  const NAMES = ["lint", "test (1)", "test (2)", "test (3)", "test", "build"];
  const familyOf = (name: string): string => groupOf(name) ?? `only ${name}`;
  const random = seededRandom(4206);
  const chance = (odds: number): boolean => random.fraction() < odds;
  const at = (): number => random.below(130) / 10 - 1;
  const anyCheck = (): Check => {
    const [start, length] = [at() + random.below(4) / 60, random.below(40) / 10 - 0.2];
    const name = random.pick(NAMES);
    const outcome = random.pick([{}, { failed: true, passed: false }, { cancelled: true, passed: false }, { passed: false }]);
    if (chance(0.15)) return running(name, start);
    const triggered = h(start) - random.below(60) * MINUTE;
    return named(name, start, start + length, { ...outcome, triggered, ...(chance(0.1) ? { start: null } : {}) });
  };
  /** Now and then with a check that starts soon after the commit, which chance alone hardly gives. */
  const anyCommit = (id: string): PullRequest["commits"][number] => {
    const pushed = at();
    const soon = chance(0.3) ? [named("build", pushed + random.below(5) / 60, pushed + 1)] : [];
    return { id, at: h(pushed), checks: [...soon, ...Array.from({ length: random.below(6) }, anyCheck)] };
  };
  const anyPr = (number: number): PullRequest =>
    pr({
      number,
      ...(chance(0.4) ? { mergedAt: null, endAt: null } : {}),
      events: Array.from({ length: random.below(3) }, () => event(random.pick(["ready", "drafted", "closed", "reopened"] as const), h(at()), "ann")),
      commits: Array.from({ length: random.below(4) }, (_, n) => anyCommit(`${String(number)}-${String(n)}`)),
    });
  const ciOf = (one: PullRequest, until: number): { pr: PullRequest; segments: Segment[] } => {
    const known = asOf(one, until);
    return { pr: known, segments: turnsOf(known, until) };
  };
  const total = (pieces: readonly CiPiece[]): number => pieces.reduce((sum, { ms }) => sum + ms, 0);
  const totalAlone = (pieces: readonly CiPiece[], keyOf: (name: string) => string): number =>
    [...aloneBy(pieces, keyOf).values()].reduce((sum, { ms }) => sum + ms, 0);
  const cases = Array.from({ length: 1500 }, () => ({ prs: [anyPr(1), anyPr(2)], until: h(random.below(200) / 10) }));

  it("never adds up to more than the CI turn, by check or by group", () => {
    let seen = 0;
    cases.forEach(({ prs, until }) => {
      const turns = prs.map((one) => ciOf(one, until));
      const pieces = piecesOfCi(turns, until);
      const ci = turns.flatMap(({ segments }) => segments).filter(({ turn }) => turn === "ci");
      expect(total(pieces)).toBe(ci.reduce((sum, { from, to }) => sum + to - from, 0));
      const byCheck = totalAlone(pieces, (name) => name);
      expect(byCheck).toBeLessThanOrEqual(totalAlone(pieces, familyOf));
      expect(totalAlone(pieces, familyOf)).toBeLessThanOrEqual(total(pieces));
      if (byCheck > 0 && byCheck < total(pieces)) seen += 1;
    });
    expect(seen).toBeGreaterThan(100);
  });

  it("splits the whole CI turn, with nothing negative and no more idle than wait", () => {
    const sumOf = (stretch: CiStretch): number => stretch.beforeStart + stretch.whileRunning + stretch.other;
    let split = 0;
    cases.forEach(({ prs, until }) => {
      const turns = prs.map((one) => ciOf(one, until));
      const stretches = stretchesOfCi(turns);
      expect(stretches.reduce((sum, stretch) => sum + sumOf(stretch), 0)).toBe(total(piecesOfCi(turns, until)));
      stretches.forEach((stretch) => {
        expect(Math.min(...Object.values(stretch))).toBeGreaterThanOrEqual(0);
        expect(stretch.idle).toBeLessThanOrEqual(stretch.beforeStart);
        if (stretch.idle > 0 && stretch.whileRunning > 0) split += 1;
      });
    });
    expect(split).toBeGreaterThan(50);
  });

  it("agrees with asking at every minute how many checks were running", () => {
    cases.slice(0, 200).forEach(({ prs, until }) => {
      const turns = prs.map((one) => ciOf(one, until));
      const sampled = prs.flatMap((one, n) => namesByMinute(one, turns[n]?.segments ?? [], until));
      const found = aloneBy(piecesOfCi(turns, until), (name) => name);
      // The CI turn outlasts its last check by a millisecond, which a sample can fall on.
      const minutesOff = NAMES.map((name) => (found.get(name)?.ms ?? 0) / MINUTE - countOf(sampled, name));
      expect(Math.max(...minutesOff.map(Math.abs))).toBeLessThan(1);
    });
  });

  it("is the same whatever happened after the period", () => {
    cases.forEach(({ prs, until }) => {
      const span = { since: h(-1), until };
      const other = prs.map((one) => withAnotherFuture(one, until));
      const [before, after] = [figuresOf(prs, span), figuresOf(other, span)];
      expect([after.ci, after.checks]).toEqual([before.ci, before.checks]);
    });
  });
});

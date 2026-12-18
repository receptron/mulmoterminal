// @vitest-environment node
import { beforeEach, describe, it, expect, vi } from "vitest";

const ghRuns: string[][] = [];
let ghAnswer: { ok: boolean; stdout: string; stderr: string } = { ok: true, stdout: "", stderr: "" };
vi.mock("../../../server/git/spawn-collect", () => ({
  spawnCollect: async (_command: string, args: string[]) => {
    ghRuns.push(args);
    return ghAnswer;
  },
}));

const { addDays, ciAfter, dayCountsOf, daysFrom, daySpan, isRateLimited, runListingOf, FINAL_AFTER_DAYS } =
  await import("../../../server/git/insights-ci-parse");
const { githubCiSource, readCi, runsArgs, MAX_DAYS_PER_SYNC } = await import("../../../server/git/insights-ci");
const { emptyInsightsCi } = await import("../../../common/repoInsights");
const { ciClassOf, ciOutcomeOf } = await import("../../../common/repoInsightsRules");
type CiSource = import("../../../server/git/insights-ci").CiSource;
type CiRun = import("../../../server/git/insights-ci-parse").CiRun;
type Listing = Awaited<ReturnType<CiSource["runsIn"]>>;

const page = (total: number, runs: [number, string, string | null, string | null][]): string => JSON.stringify({ total, runs });
const run = (id: number, event: string, branch: string | null, conclusion: string): CiRun => ({ id, event, branch, conclusion });

beforeEach(() => {
  ghRuns.length = 0;
  ghAnswer = { ok: true, stdout: "", stderr: "" };
});

describe("the counting rules", () => {
  it("puts a PR run on the PR line, a push to the default branch on the other, and the rest on neither", () => {
    expect(ciClassOf("pull_request", false)).toBe("pullRequest");
    expect(ciClassOf("push", true)).toBe("defaultPush");
    expect(ciClassOf("push", false)).toBe("other");
    expect(ciClassOf("schedule", true)).toBe("other");
    expect(ciClassOf("pull_request_target", false)).toBe("other");
  });
  it("counts failed, timed-out and unstartable runs as failures, and leaves cancelled, skipped and unfinished out", () => {
    expect(ciOutcomeOf("success")).toBe("success");
    ["failure", "timed_out", "startup_failure"].forEach((conclusion) => expect(ciOutcomeOf(conclusion)).toBe("failure"));
    ["cancelled", "skipped", "neutral", "action_required", "stale", "pending"].forEach((conclusion) => expect(ciOutcomeOf(conclusion)).toBeNull());
  });
});

describe("days", () => {
  it("steps UTC days across a month and a year", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("lists the days through the last, both counted, at most the limit", () => {
    expect(daysFrom("2026-01-30", "2026-02-02", 10)).toEqual(["2026-01-30", "2026-01-31", "2026-02-01", "2026-02-02"]);
    expect(daysFrom("2026-01-30", "2026-02-02", 2)).toEqual(["2026-01-30", "2026-01-31"]);
    expect(daysFrom("2026-02-03", "2026-02-02", 10)).toEqual([]);
    expect(daySpan("2026-01-01", "2026-01-01")).toBe(1);
  });
});

describe("runListingOf", () => {
  it("reads one page per line, takes GitHub's count, and keeps a run listed twice once", () => {
    const listing = runListingOf(
      `${page(3, [
        [1, "push", "main", "success"],
        [2, "pull_request", "f", null],
      ])}\n${page(3, [
        [2, "pull_request", "f", null],
        [3, "push", null, "failure"],
      ])}\n`,
    );
    expect(listing).toEqual({ total: 3, runs: [run(1, "push", "main", "success"), run(2, "pull_request", "f", "pending"), run(3, "push", null, "failure")] });
  });
  it("is null when a line does not read or there is none", () => {
    expect(runListingOf(`${page(1, [])}\n{not json`)).toBeNull();
    expect(runListingOf(JSON.stringify({ total: 1, runs: [[1, "push"]] }))).toBeNull();
    expect(runListingOf("")).toBeNull();
  });
});

describe("dayCountsOf", () => {
  it("counts each line per conclusion against the default branch", () => {
    const runs = [
      run(1, "push", "main", "success"),
      run(2, "push", "main", "failure"),
      run(3, "push", "feat", "failure"),
      run(4, "pull_request", "feat", "success"),
    ];
    expect(dayCountsOf(runs, "main")).toEqual({ defaultPush: { success: 1, failure: 1 }, pullRequest: { success: 1 }, other: { failure: 1 } });
    expect(dayCountsOf(runs, "trunk").defaultPush).toEqual({});
  });
});

describe("ciAfter", () => {
  const counts = { defaultPush: { success: 1 }, pullRequest: {}, other: {} };
  const empty = { defaultPush: {}, pullRequest: {}, other: {} };
  const today = "2026-03-20";
  const settled = addDays(today, -FINAL_AFTER_DAYS);

  it("keeps the days read, drops one read as empty, and settles the old ones", () => {
    const before = { finalThrough: null, readThrough: null, days: { "2026-03-12": counts } };
    const after = ciAfter(
      before,
      [
        { day: "2026-03-12", counts: empty },
        { day: settled, counts },
        { day: today, counts },
      ],
      today,
    );
    expect(after).toEqual({ finalThrough: settled, readThrough: today, days: { [settled]: counts, [today]: counts } });
  });
  it("takes nothing from the first day that failed on, so the days kept run unbroken", () => {
    const reads = [
      { day: "2026-03-01", counts },
      { day: "2026-03-02", error: "reset" },
      { day: "2026-03-03", counts },
    ];
    const after = ciAfter(emptyInsightsCi(), reads, today);
    expect(after.finalThrough).toBe("2026-03-01");
    expect(Object.keys(after.days)).toEqual(["2026-03-01"]);
    expect(after.readThrough).toBe("2026-03-01");
    expect(ciAfter({ ...emptyInsightsCi(), finalThrough: "2026-02-28" }, [{ day: "2026-03-01", error: "x" }], today).finalThrough).toBe("2026-02-28");
  });
  it("does not settle a recent day", () => {
    expect(ciAfter(emptyInsightsCi(), [{ day: addDays(settled, 1), counts }], today).finalThrough).toBeNull();
  });
});

const NOW = new Date("2026-03-20T12:00:00Z");

/** A source over runs by day, `byDay[day]` that day's runs; an hour has none unless `over` says so. */
function fakeSource(byDay: Record<string, CiRun[]>, over: Partial<CiSource> = {}): CiSource & { asked: string[] } {
  const asked: string[] = [];
  const runsIn: CiSource["runsIn"] =
    over.runsIn ??
    (async (_repo, window) => {
      const runs = window.length === "YYYY-MM-DD".length ? (byDay[window] ?? []) : [];
      return { total: runs.length, runs };
    });
  return {
    defaultBranch: async () => ({ branch: "main" }),
    anyBefore: async (_repo, day) => ({ any: Object.keys(byDay).some((key) => key < day) }),
    ...over,
    asked,
    runsIn: async (repo, window) => {
      asked.push(window);
      return runsIn(repo, window);
    },
  };
}

describe("readCi", () => {
  it("finds the first day with a run, reads every day from it, and settles the old ones", async () => {
    const source = fakeSource({ "2026-03-01": [run(1, "push", "main", "failure")], "2026-03-18": [run(2, "pull_request", "x", "success")] });
    const result = await readCi("o/r", emptyInsightsCi(), NOW, source);
    expect(result.error).toBeNull();
    expect(source.asked[0]).toBe("2026-03-01");
    expect(source.asked.at(-1)).toBe("2026-03-20");
    expect(result.ci).toEqual({
      finalThrough: "2026-03-13",
      readThrough: "2026-03-20",
      days: {
        "2026-03-01": { defaultPush: { failure: 1 }, pullRequest: {}, other: {} },
        "2026-03-18": { defaultPush: {}, pullRequest: { success: 1 }, other: {} },
      },
    });
  });

  it("goes on from the settled day, and reads nothing when there has never been a run", async () => {
    const source = fakeSource({});
    expect((await readCi("o/r", { ...emptyInsightsCi(), finalThrough: "2026-03-17" }, NOW, source)).ci.readThrough).toBe("2026-03-20");
    expect(source.asked).toEqual(["2026-03-18", "2026-03-19", "2026-03-20"]);
    const never = fakeSource({});
    expect(await readCi("o/r", emptyInsightsCi(), NOW, never)).toEqual({ ci: { ...emptyInsightsCi(), readThrough: "2026-03-20" }, error: null });
    expect(never.asked).toEqual([]);
  });

  it("reads at most so many days in one sync", async () => {
    const source = fakeSource({ "2019-08-01": [] }, { anyBefore: async () => ({ any: true }) });
    const result = await readCi("o/r", emptyInsightsCi(), NOW, source);
    expect(source.asked).toHaveLength(MAX_DAYS_PER_SYNC);
    expect(result.ci.readThrough).toBe(addDays("2019-08-01", MAX_DAYS_PER_SYNC - 1));
  });

  const SETTLED_TO_19 = { ...emptyInsightsCi(), finalThrough: "2026-03-19" };
  const many = Array.from({ length: 1001 }, (_, index) => run(index, "push", "main", "success"));
  /** A day of `day` runs over the listing limit, its hours each answering what `hour(window)` gives. */
  const busyDay =
    (day: number, hour: (window: string) => Listing): CiSource["runsIn"] =>
    async (_repo, window) =>
      window.length === "YYYY-MM-DD".length ? { total: day, runs: many.slice(0, 1000) } : hour(window);
  const hourOf = (window: string): number => Number(window.slice(11, 13));
  const spread = (window: string) => {
    const runs = many.filter((entry) => entry.id % 24 === hourOf(window));
    return { total: runs.length, runs };
  };

  it("asks a day of more than 1000 runs by the hour, and takes the hours when they hold the day", async () => {
    const source = fakeSource({}, { runsIn: busyDay(1001, spread) });
    const result = await readCi("o/r", SETTLED_TO_19, NOW, source);
    expect(result.error).toBeNull();
    expect(source.asked.filter((window) => window.startsWith("2026-03-20T"))).toHaveLength(24);
    expect(source.asked).toContain("2026-03-20T23:00:00Z..2026-03-20T23:59:59Z");
    expect(result.ci.days["2026-03-20"]?.defaultPush).toEqual({ success: 1001 });
  });

  it("fails a busy day whose hours hold fewer runs than the day, counting a run listed in two hours once", async () => {
    const empty = await readCi("o/r", SETTLED_TO_19, NOW, fakeSource({}, { runsIn: busyDay(1001, () => ({ total: 0, runs: [] })) }));
    expect(empty.error).toContain("read by the hour as 0 against GitHub's 1001");
    const twice = (window: string) => (hourOf(window) === 0 ? { total: 1001, runs: many } : { total: 1, runs: [many[0]] });
    const doubled = await readCi("o/r", SETTLED_TO_19, NOW, fakeSource({}, { runsIn: busyDay(1002, twice) }));
    expect(doubled.error).toContain("read by the hour as 1001 against GitHub's 1002");
    expect(doubled.ci).toEqual(SETTLED_TO_19);
    const oneShort = (window: string) => (hourOf(window) === 5 ? { total: 2, runs: [many[0]] } : { total: 0, runs: [] });
    expect((await readCi("o/r", SETTLED_TO_19, NOW, fakeSource({}, { runsIn: busyDay(1001, oneShort) }))).error).toContain("read as 1 against GitHub's 2");
  });

  it("asks a failed day once more before giving up, and keeps nothing from it on", async () => {
    const answers: Listing[] = [{ error: "connection reset" }];
    const flaky = fakeSource(
      {},
      {
        runsIn: async (_repo, window) =>
          window === "2026-03-19" ? (answers.shift() ?? { total: 1, runs: [run(1, "push", "main", "success")] }) : { total: 0, runs: [] },
      },
    );
    expect((await readCi("o/r", { ...emptyInsightsCi(), finalThrough: "2026-03-18" }, NOW, flaky)).error).toBeNull();
    const down = fakeSource({}, { runsIn: async (_repo, window) => (window === "2026-03-19" ? { error: "down" } : { total: 0, runs: [] }) });
    const result = await readCi("o/r", { ...emptyInsightsCi(), finalThrough: "2026-03-18" }, NOW, down);
    expect(result.error).toBe("down");
    expect(result.ci.readThrough).toBeNull();
    expect(down.asked.filter((window) => window === "2026-03-19")).toHaveLength(2);
  });

  it("asks a day whose listing and count disagree twice in all", async () => {
    const short = fakeSource({}, { runsIn: async () => ({ total: 1, runs: [] }) });
    const result = await readCi("o/r", { ...emptyInsightsCi(), finalThrough: "2026-03-19" }, NOW, short);
    expect(result.error).toContain("read as 0 against GitHub's 1");
    expect(short.asked).toEqual(["2026-03-20", "2026-03-20"]);
  });

  it("does not skip a first day that failed: the next sync searches for it again", async () => {
    const byDay = { "2026-03-01": [run(1, "push", "main", "failure")], "2026-03-02": [run(2, "push", "main", "success")] };
    const failing = fakeSource(byDay, { runsIn: async (_repo, window) => (window === "2026-03-01" ? { error: "reset" } : { total: 0, runs: [] }) });
    const first = await readCi("o/r", emptyInsightsCi(), NOW, failing);
    expect(first.ci).toEqual(emptyInsightsCi());
    const second = await readCi("o/r", first.ci, NOW, fakeSource(byDay));
    expect(second.error).toBeNull();
    expect(Object.keys(second.ci.days)).toEqual(["2026-03-01", "2026-03-02"]);
  });

  it("starts from the first run day even when a later day is already kept", async () => {
    const kept = { finalThrough: null, readThrough: "2026-03-02", days: { "2026-03-02": { defaultPush: { success: 1 }, pullRequest: {}, other: {} } } };
    const source = fakeSource({ "2026-03-01": [run(1, "push", "main", "failure")], "2026-03-02": [run(2, "push", "main", "success")] });
    const result = await readCi("o/r", kept, NOW, source);
    expect(source.asked[0]).toBe("2026-03-01");
    expect(Object.keys(result.ci.days).sort()).toEqual(["2026-03-01", "2026-03-02"]);
  });

  it("reads again a kept day before the first run found, so a run deleted there leaves the count", async () => {
    const kept = { finalThrough: null, readThrough: "2026-03-18", days: { "2026-03-16": { defaultPush: { failure: 1 }, pullRequest: {}, other: {} } } };
    const later = await readCi("o/r", kept, NOW, fakeSource({ "2026-03-18": [run(2, "push", "main", "success")] }));
    expect(Object.keys(later.ci.days)).toEqual(["2026-03-18"]);
    const gone = await readCi("o/r", kept, NOW, fakeSource({}));
    expect(gone.ci.days).toEqual({});
    expect(gone.ci.readThrough).toBe("2026-03-20");
  });

  it("asks no day past the batch holding the first that failed", async () => {
    const down = fakeSource({}, { runsIn: async (_repo, window) => (window === "2026-03-05" ? { error: "down" } : { total: 0, runs: [] }) });
    await readCi("o/r", { ...emptyInsightsCi(), finalThrough: "2026-03-01" }, NOW, down);
    expect([...new Set(down.asked)]).toEqual(["2026-03-02", "2026-03-03", "2026-03-04", "2026-03-05"]);
  });

  it("never has more than four requests open, however busy the days", async () => {
    const open = { now: 0, most: 0 };
    const slow: CiSource["runsIn"] = async (repo, window) => {
      open.now += 1;
      open.most = Math.max(open.most, open.now);
      await new Promise((resolve) => setTimeout(resolve, 1));
      open.now -= 1;
      return busyDay(1001, spread)(repo, window);
    };
    const result = await readCi("o/r", { ...emptyInsightsCi(), finalThrough: "2026-03-14" }, NOW, fakeSource({}, { runsIn: slow }));
    expect(result.error).toBeNull();
    expect(open.most).toBe(4);
  });

  it("stops asking once GitHub answers with its rate limit, and does not retry it", async () => {
    const limited = fakeSource({}, { runsIn: async () => ({ error: "gh: API rate limit exceeded for user (HTTP 403)" }) });
    const result = await readCi("o/r", { ...emptyInsightsCi(), finalThrough: "2026-01-01" }, NOW, limited);
    expect(result.error).toContain("rate limit");
    expect(limited.asked.length).toBeLessThanOrEqual(4);
    const busyLimited = fakeSource({}, { runsIn: busyDay(1001, () => ({ error: "You have exceeded a secondary rate limit" })) });
    await readCi("o/r", { ...emptyInsightsCi(), finalThrough: "2026-01-01" }, NOW, busyLimited);
    expect(busyLimited.asked.length).toBeLessThanOrEqual(4 + 4);
  });

  it("tells a rate limit from another failure", () => {
    expect(isRateLimited("gh: API rate limit exceeded for user ID 1. (HTTP 403)")).toBe(true);
    expect(isRateLimited("You have exceeded a secondary rate limit")).toBe(true);
    expect(isRateLimited("gh: Too Many Requests (HTTP 429)")).toBe(true);
    expect(isRateLimited("gh: Server Error (HTTP 502)")).toBe(false);
  });

  it("changes nothing when the default branch or the first day cannot be read", async () => {
    const ci = { ...emptyInsightsCi(), finalThrough: "2026-03-01" };
    expect(await readCi("o/r", ci, NOW, fakeSource({}, { defaultBranch: async () => ({ error: "404" }) }))).toEqual({ ci, error: "404" });
    const blind = fakeSource({}, { anyBefore: async () => ({ error: "rate limited" }) });
    expect(await readCi("o/r", emptyInsightsCi(), NOW, blind)).toEqual({ ci: emptyInsightsCi(), error: "rate limited" });
  });
});

describe("the GitHub source", () => {
  it("lists a window's runs, trimmed, every page, without the PR details", async () => {
    const args = runsArgs("o/r", "2026-03-01T05:00:00Z..2026-03-01T05:59:59Z");
    expect(args).toContain("--paginate");
    expect(args.at(-1)).toBe("{total: .total_count, runs: [.workflow_runs[] | [.id, .event, .head_branch, .conclusion]]} | tojson");
    expect(args.find((arg) => arg.startsWith("repos/"))).toBe(
      "repos/o/r/actions/runs?per_page=100&exclude_pull_requests=true&created=2026-03-01T05%3A00%3A00Z..2026-03-01T05%3A59%3A59Z",
    );
    ghAnswer = { ok: true, stdout: page(1, [[7, "push", "main", "success"]]), stderr: "" };
    expect(await githubCiSource.runsIn("o/r", "2026-03-01")).toEqual({ total: 1, runs: [run(7, "push", "main", "success")] });
    ghAnswer = { ok: true, stdout: "{broken", stderr: "" };
    expect(await githubCiSource.runsIn("o/r", "2026-03-01")).toHaveProperty("error");
    ghAnswer = { ok: false, stdout: "", stderr: "HTTP 502" };
    expect(await githubCiSource.runsIn("o/r", "2026-03-01")).toEqual({ error: "HTTP 502" });
  });

  it("asks whether any run is older than a day, and reads the default branch", async () => {
    ghAnswer = { ok: true, stdout: "3\n", stderr: "" };
    expect(await githubCiSource.anyBefore("o/r", "2026-03-01")).toEqual({ any: true });
    expect(ghRuns.at(-1)?.find((arg) => arg.startsWith("repos/"))).toContain("per_page=1&exclude_pull_requests=true&created=%3C2026-03-01");
    ghAnswer = { ok: true, stdout: "0\n", stderr: "" };
    expect(await githubCiSource.anyBefore("o/r", "2026-03-01")).toEqual({ any: false });
    expect(ghRuns.at(-1)?.slice(-2)).toEqual(["--jq", ".total_count"]);
    ghAnswer = { ok: true, stdout: "trunk\n", stderr: "" };
    expect(await githubCiSource.defaultBranch("o/r")).toEqual({ branch: "trunk" });
    expect(ghRuns.at(-1)).toEqual(expect.arrayContaining(["repos/o/r", "--jq", ".default_branch"]));
    ghAnswer = { ok: false, stdout: "", stderr: "" };
    expect(await githubCiSource.defaultBranch("o/r")).toHaveProperty("error");
  });
});

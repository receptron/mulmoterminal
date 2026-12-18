// @vitest-environment node
import { beforeEach, describe, it, expect, vi } from "vitest";

const ghRuns: string[][] = [];
type GhAnswer = { ok: boolean; stdout: string; stderr: string };
let ghAnswer: GhAnswer = { ok: true, stdout: "", stderr: "" };
const ghQueue: GhAnswer[] = [];
let ghRespond: ((args: string[]) => Promise<GhAnswer>) | null = null;
vi.mock("../../../server/git/spawn-collect", () => ({
  spawnCollect: async (_command: string, args: string[]) => {
    ghRuns.push(args);
    if (ghRespond) return ghRespond(args);
    return ghQueue.shift() ?? ghAnswer;
  },
}));

const { addDays, ciAfter, createdFilter, dayCountsOf, dayWindow, daysFrom, daySpan, halves, isRateLimited, runListingOf, FINAL_AFTER_DAYS } =
  await import("../../../server/git/insights-ci-parse");
const { githubCiSource, readCi, runsArgs, MAX_DAYS_PER_SYNC } = await import("../../../server/git/insights-ci");
const { emptyInsightsCi } = await import("../../../common/repoInsights");
const { ciClassOf, ciOutcomeOf } = await import("../../../common/repoInsightsRules");
type CiSource = import("../../../server/git/insights-ci").CiSource;
type CiRun = import("../../../server/git/insights-ci-parse").CiRun;
type Listing = Awaited<ReturnType<CiSource["runsIn"]>>;

const page = (total: number, runs: [number, string, string | null, string | null][]): string => JSON.stringify({ total, runs });
const run = (id: number, event: string, branch: string | null, conclusion: string): CiRun => ({ id, event, branch, conclusion });
/** One page of `count` pushes numbered from `from`, as gh prints it for a window counting `total`. */
const pagedAnswer = (total: number, from: number, count: number): GhAnswer => ({
  ok: true,
  stdout: page(
    total,
    Array.from({ length: count }, (_, index) => [from + index, "push", "main", "success"]),
  ),
  stderr: "",
});

const SETTLED_TO_19_FOR_GH = { finalThrough: "2026-03-19", readThrough: null, days: {} };

beforeEach(() => {
  ghRuns.length = 0;
  ghQueue.length = 0;
  ghRespond = null;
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
  /** GitHub as measured: a window counts every run created in it and lists at most 1000. Each
   *  run sits at a second of the day; `answer` can replace what one window gives. */
  const spanOf = (day: string, window: string): number[] => {
    if (window === day) return [0, 86399];
    if (!window.includes("..")) return [1, 0];
    const start = Date.parse(`${day}T00:00:00Z`) / 1000;
    return window.split("..").map((at) => Date.parse(at) / 1000 - start);
  };
  type Whole = { total: number; runs: CiRun[] };
  const timed =
    (day: string, seconds: readonly number[], answer?: (window: string, listing: Whole) => Listing): CiSource["runsIn"] =>
    async (_repo, window) => {
      const [from, to] = spanOf(day, window);
      const inside = seconds.flatMap((second, id) => (second >= (from ?? 0) && second <= (to ?? -1) ? [run(id, "push", "main", "success")] : []));
      const listing = { total: inside.length, runs: inside.slice(0, 1000) };
      return answer ? answer(window, listing) : listing;
    };
  const HOUR_18 = 18 * 3600;
  /** 1538 runs inside one hour, as measured on a busy repository. */
  const busyHour = Array.from({ length: 1538 }, (_, index) => HOUR_18 + (index % 3600));

  it("splits a window over the listing limit until each part lists whole, and reads on past it", async () => {
    const source = fakeSource({}, { runsIn: timed("2026-03-19", busyHour) });
    const result = await readCi("o/r", { ...emptyInsightsCi(), finalThrough: "2026-03-18" }, NOW, source);
    expect(result.error).toBeNull();
    expect(result.ci.days["2026-03-19"]?.defaultPush).toEqual({ success: 1538 });
    expect(source.asked).toContain("2026-03-20");
    expect(source.asked).toContain("2026-03-19T12:00:00Z..2026-03-19T23:59:59Z");
  });

  it("fails a window whose parts hold fewer distinct runs than it counts, and takes one more", async () => {
    const seconds = Array.from({ length: 1001 }, (_, index) => index * 60);
    const day = "2026-03-20";
    const read = (answer: (window: string, listing: Whole) => Listing) =>
      readCi("o/r", SETTLED_TO_19, NOW, fakeSource({}, { runsIn: timed(day, seconds, answer) }));
    const emptyParts = await read((window, listing) => (window === day ? listing : { total: 0, runs: [] }));
    expect(emptyParts.error).toContain("read in parts as 0 against GitHub's 1001");
    const first = (window: string): boolean => window.startsWith(`${day}T00:00:00Z..`);
    // The second half lists a run of the first in place of one of its own: as many runs, one fewer distinct.
    const repeated = await read((window, listing) =>
      first(window) || window === day ? listing : { total: listing.total, runs: [run(0, "push", "main", "success"), ...listing.runs.slice(1)] },
    );
    expect(repeated.error).toContain("read in parts as 1000 against GitHub's 1001");
    expect(repeated.ci).toEqual(SETTLED_TO_19);
    const meanwhile = await read((window, listing) =>
      window === day || !first(window) ? listing : { total: listing.total + 1, runs: [...listing.runs, run(5000, "push", "main", "failure")] },
    );
    expect(meanwhile.error).toBeNull();
    expect(meanwhile.ci.days[day]?.defaultPush).toEqual({ success: 1001, failure: 1 });
  });

  it("fails a part that lists fewer runs than it counts, even when its sibling makes up the day's capped count", async () => {
    const day = "2026-03-20";
    const morning = Array.from({ length: 1500 }, (_, index) => index * 28);
    const evening = Array.from({ length: 600 }, (_, index) => 43200 + index * 70);
    const source = fakeSource(
      {},
      {
        runsIn: timed(day, [...morning, ...evening], (window, listing) => {
          if (window === day) return { total: 1001, runs: listing.runs };
          return window === `${day}T00:00:00Z..${day}T05:59:59Z` ? { total: 0, runs: [] } : listing;
        }),
      },
    );
    const result = await readCi("o/r", SETTLED_TO_19, NOW, source);
    expect(result.error).toContain("against GitHub's 1500");
    expect(result.ci).toEqual(SETTLED_TO_19);
    expect(source.asked.filter((window) => window === day)).toHaveLength(2);
  });

  it("fails a single second that holds more runs than GitHub lists", async () => {
    const crowded = await readCi(
      "o/r",
      SETTLED_TO_19,
      NOW,
      fakeSource(
        {},
        {
          runsIn: timed(
            "2026-03-20",
            Array.from({ length: 1001 }, () => 30),
          ),
        },
      ),
    );
    expect(crowded.error).toContain("more than GitHub lists for one second");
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

  it("replaces a day's counts when a rerun turns its failure into a success", async () => {
    const failed = {
      finalThrough: "2026-03-14",
      readThrough: "2026-03-18",
      days: { "2026-03-18": { defaultPush: { failure: 1 }, pullRequest: {}, other: {} } },
    };
    const rerun = await readCi("o/r", failed, NOW, fakeSource({ "2026-03-18": [run(1, "push", "main", "success")] }));
    expect(rerun.ci.days["2026-03-18"]).toEqual({ defaultPush: { success: 1 }, pullRequest: {}, other: {} });
  });

  it("reads again a kept day before the first run found, so a run deleted there leaves the count", async () => {
    const kept = { finalThrough: null, readThrough: "2026-03-18", days: { "2026-03-16": { defaultPush: { failure: 1 }, pullRequest: {}, other: {} } } };
    const later = await readCi("o/r", kept, NOW, fakeSource({ "2026-03-18": [run(2, "push", "main", "success")] }));
    expect(Object.keys(later.ci.days)).toEqual(["2026-03-18"]);
    const gone = await readCi("o/r", kept, NOW, fakeSource({}));
    expect(gone.ci.days).toEqual({});
    expect(gone.ci.readThrough).toBe("2026-03-20");
  });

  it("keeps the days of earlier reads, and where they reached, when a later day fails", async () => {
    const day = { defaultPush: { failure: 2 }, pullRequest: {}, other: {} };
    const earlier = { finalThrough: "2026-03-01", readThrough: "2026-03-18", days: { "2026-02-20": day, "2026-03-18": day } };
    const down = fakeSource({}, { runsIn: async (_repo, window) => (window === "2026-03-02" ? { error: "down" } : { total: 0, runs: [] }) });
    const result = await readCi("o/r", earlier, NOW, down);
    expect(result.error).toBe("down");
    expect(result.ci).toEqual(earlier);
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
      return timed("2026-03-15", busyHour)(repo, window);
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
    const busyLimited = fakeSource(
      {},
      {
        runsIn: timed("2026-01-02", busyHour, (window, listing) => (window === "2026-01-02" ? listing : { error: "You have exceeded a secondary rate limit" })),
      },
    );
    await readCi("o/r", { ...emptyInsightsCi(), finalThrough: "2026-01-01" }, NOW, busyLimited);
    expect(busyLimited.asked.length).toBeLessThanOrEqual(4 + 4);
  });

  it("names a whole UTC day by its date and a part of one by its range, halving down to a second", () => {
    const day = dayWindow("2026-03-01");
    expect(createdFilter(day)).toBe("2026-03-01");
    const [morning, evening] = halves(day) ?? [];
    expect(morning && createdFilter(morning)).toBe("2026-03-01T00:00:00Z..2026-03-01T11:59:59Z");
    expect(evening && createdFilter(evening)).toBe("2026-03-01T12:00:00Z..2026-03-01T23:59:59Z");
    expect(halves({ from: day.from, to: day.from + 2 })).toEqual([
      { from: day.from, to: day.from + 1 },
      { from: day.from + 2, to: day.from + 2 },
    ]);
    expect(halves({ from: day.from, to: day.from })).toBeNull();
  });

  it("starts none of the requests already waiting once one is rate limited", async () => {
    const parts: string[] = [];
    let releaseParts: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (releaseParts = resolve));
    const runsIn: CiSource["runsIn"] = async (_repo, window) => {
      if (!window.includes("..")) return { total: 2000, runs: [] };
      parts.push(window);
      const mine = parts.length;
      if (mine === 4) setTimeout(releaseParts, 5);
      await held;
      return mine === 1 ? { error: "API rate limit exceeded (HTTP 403)" } : { total: 0, runs: [] };
    };
    const result = await readCi("o/r", { ...emptyInsightsCi(), finalThrough: "2026-03-15" }, NOW, fakeSource({}, { runsIn }));
    expect(result.error).toContain("rate limit");
    expect(parts).toHaveLength(4);
  });

  it("starts no window's remaining pages once another window is rate limited", async () => {
    ghRespond = async (args) => {
      const url = args.find((arg) => arg.startsWith("repos/")) ?? "";
      if (url === "repos/o/r") return { ok: true, stdout: "main\n", stderr: "" };
      if (url.includes("created=2026-03-17")) return { ok: false, stdout: "", stderr: "API rate limit exceeded (HTTP 403)" };
      await new Promise((resolve) => setTimeout(resolve, 5));
      return pagedAnswer(150, 0, 100);
    };
    const result = await readCi("o/r", { ...emptyInsightsCi(), finalThrough: "2026-03-16" }, NOW, githubCiSource);
    expect(result.error).toContain("rate limit");
    expect(ghRuns.filter((args) => args.some((arg) => arg.includes("&page=")))).toEqual([]);
  });

  it("starts no later page of a window once another window is refused during its page 2", async () => {
    let pageTwoAsked: () => void = () => undefined;
    const pageTwo = new Promise<void>((resolve) => (pageTwoAsked = resolve));
    ghRespond = async (args) => {
      const url = args.find((arg) => arg.startsWith("repos/")) ?? "";
      if (url === "repos/o/r") return { ok: true, stdout: "main\n", stderr: "" };
      if (url.includes("created=2026-03-17")) {
        await pageTwo;
        return { ok: false, stdout: "", stderr: "API rate limit exceeded (HTTP 403)" };
      }
      if (!url.includes("created=2026-03-18")) return pagedAnswer(0, 0, 0);
      if (url.endsWith("&page=2")) {
        pageTwoAsked();
        await new Promise((resolve) => setTimeout(resolve, 20));
        return pagedAnswer(260, 100, 100);
      }
      return pagedAnswer(260, 0, 100);
    };
    const result = await readCi("o/r", { ...emptyInsightsCi(), finalThrough: "2026-03-16" }, NOW, githubCiSource);
    expect(result.error).toContain("rate limit");
    const urls = ghRuns.map((args) => args.find((arg) => arg.startsWith("repos/")) ?? "");
    expect(urls.some((url) => url.endsWith("&page=2"))).toBe(true);
    expect(urls.filter((url) => url.endsWith("&page=3"))).toEqual([]);
  });

  it("recognises a rate limit that gh reports after other output", async () => {
    ghRespond = async (args) => {
      const url = args.find((arg) => arg.startsWith("repos/")) ?? "";
      if (url === "repos/o/r") return { ok: true, stdout: "main\n", stderr: "" };
      return { ok: false, stdout: "", stderr: `${"warning: ".repeat(40)}\ngh: API rate limit exceeded for user ID 1. (HTTP 403)` };
    };
    const result = await readCi("o/r", SETTLED_TO_19_FOR_GH, NOW, githubCiSource);
    expect(result.error).toContain("rate limit");
    expect(ghRuns.filter((args) => args.some((arg) => arg.includes("/actions/runs")))).toHaveLength(1);
  });

  it("stops paging once a later page counts the window past the listing limit, and reads exactly 1000 to the end", async () => {
    ghQueue.push(pagedAnswer(1000, 0, 100), pagedAnswer(1001, 100, 100));
    expect(await githubCiSource.runsIn("o/r", "2026-03-18")).toMatchObject({ total: 1001 });
    expect(ghRuns).toHaveLength(2);
    ghRuns.length = 0;
    ghQueue.push(...Array.from({ length: 10 }, (_, index) => pagedAnswer(1000, index * 100, 100)));
    const whole = await githubCiSource.runsIn("o/r", "2026-03-18");
    expect("runs" in whole && whole.runs.length).toBe(1000);
    expect(ghRuns).toHaveLength(10);
  });

  it("reads a window of three pages page by page to its count", async () => {
    ghQueue.push(pagedAnswer(260, 0, 100), pagedAnswer(260, 100, 100), pagedAnswer(260, 200, 60));
    const whole = await githubCiSource.runsIn("o/r", "2026-03-18");
    expect("runs" in whole && whole.runs.length).toBe(260);
    expect(ghRuns.map((args) => args.find((arg) => arg.startsWith("repos/"))?.match(/&page=\d+$/)?.[0] ?? "first")).toEqual(["first", "&page=2", "&page=3"]);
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
  it("reads a window's first page alone, and the rest only when the window lists whole", async () => {
    ghQueue.push(pagedAnswer(2500, 0, 100));
    expect(await githubCiSource.runsIn("o/r", "2026-03-19")).toMatchObject({ total: 2500 });
    expect(ghRuns).toHaveLength(1);
    expect(ghRuns[0]).not.toContain("--paginate");
    ghRuns.length = 0;
    ghQueue.push(pagedAnswer(150, 0, 100), pagedAnswer(150, 100, 50));
    const whole = await githubCiSource.runsIn("o/r", "2026-03-19");
    expect("runs" in whole && whole.runs.length).toBe(150);
    expect(ghRuns.flat()).not.toContain("--paginate");
    expect(ghRuns[1]?.find((arg) => arg.startsWith("repos/"))).toMatch(/&page=2$/);
    ghRuns.length = 0;
    ghQueue.push(pagedAnswer(150, 0, 100), pagedAnswer(160, 60, 100));
    expect(await githubCiSource.runsIn("o/r", "2026-03-19")).toMatchObject({ total: 160, runs: expect.any(Array) });
    expect(ghRuns).toHaveLength(2);
    ghQueue.push(pagedAnswer(150, 0, 100), pagedAnswer(140, 60, 90));
    const shifted = await githubCiSource.runsIn("o/r", "2026-03-19");
    expect(shifted).toMatchObject({ total: 150 });
    expect("runs" in shifted && new Set(shifted.runs.map((entry) => entry.id)).size).toBe(150);
    expect("runs" in shifted && shifted.runs.length).toBe(150);
    ghRuns.length = 0;
    ghQueue.push(pagedAnswer(100, 0, 100));
    await githubCiSource.runsIn("o/r", "2026-03-19");
    ghQueue.push(pagedAnswer(0, 0, 0));
    await githubCiSource.runsIn("o/r", "2026-03-19");
    expect(ghRuns).toHaveLength(2);
    ghRuns.length = 0;
    ghQueue.push(pagedAnswer(150, 0, 100), { ok: false, stdout: "", stderr: "HTTP 502" });
    expect(await githubCiSource.runsIn("o/r", "2026-03-19")).toEqual({ error: "HTTP 502" });
  });

  it("lists a window's runs, trimmed, without the PR details", async () => {
    const args = runsArgs("o/r", "2026-03-01T05:00:00Z..2026-03-01T05:59:59Z");
    expect(args).not.toContain("--paginate");
    expect(runsArgs("o/r", "2026-03-01", 3)).not.toContain("--paginate");
    expect(runsArgs("o/r", "2026-03-01", 3).find((arg) => arg.startsWith("repos/"))).toMatch(/&page=3$/);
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
    ghAnswer = { ok: true, stdout: "\n", stderr: "" };
    expect(await githubCiSource.anyBefore("o/r", "2026-03-01")).toHaveProperty("error");
    ghAnswer = { ok: true, stdout: "trunk\n", stderr: "" };
    expect(await githubCiSource.defaultBranch("o/r")).toEqual({ branch: "trunk" });
    expect(ghRuns.at(-1)).toEqual(expect.arrayContaining(["repos/o/r", "--jq", ".default_branch"]));
    ghAnswer = { ok: false, stdout: "", stderr: "" };
    expect(await githubCiSource.defaultBranch("o/r")).toHaveProperty("error");
  });
});

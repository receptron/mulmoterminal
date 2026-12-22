// @vitest-environment node
// The pull requests that had to be repaired afterwards (#4214): what a diff replaced, who wrote it, and the groups.
import { describe, expect, it } from "vitest";
import { readReplacedLines } from "../../../server/skills/mulmoterminal-repo-report/blame.mjs";
import {
  isRepair,
  repairFigures,
  repairsToTrace,
  replacedLines,
  type RepairGroup,
  type ReplacedLine,
  type Writer,
} from "../../../server/skills/mulmoterminal-repo-report/repairs.mjs";
import type { PullRequest } from "../../../server/skills/mulmoterminal-repo-report/turns.mjs";
import { h, pr } from "../../helpers/repoReport";
import { seededRandom, type SeededRandom } from "../../helpers/seededRandom";

const window = { since: h(0), until: h(24 * 60) };
const day = (days: number): number => h(24 * days);
const fix = (number: number, days: number, over: Partial<PullRequest> = {}): PullRequest =>
  pr({ number, title: `fix: ${String(number)}`, mergedAt: day(days), ...over });
const writer = (number: number, days: number, title = `feat: ${String(number)}`): Writer => ({ number, title, bugLabel: false, mergedAt: day(days) });
const line = (by: Writer | null, path = "src/a.ts"): ReplacedLine => ({ path, text: "return value;", writer: by });
const lines = (count: number, by: Writer | null, path?: string): ReplacedLine[] => Array.from({ length: count }, () => line(by, path));
const figuresOf = (repairs: PullRequest[], read: [number, ReplacedLine[] | null][], problem: string | null = null) =>
  repairFigures(repairsToTrace(repairs, window), { read: new Map(read), problem });

describe("what counts as a repair", () => {
  it("is a fix or a revert, but not a new version of a dependency", () => {
    const titles = ["fix: a", "Bug in b", 'Revert "feat: c"', "chore: revert the cache", "chore(x)!: revert y", " revert: z"];
    expect(titles.filter((title) => isRepair({ title, bugLabel: false }))).toEqual(titles);
    const others = ["feat: reverting a move", "fix(deps): update all", "Fix(deps-dev): x", "chore: prevent a revert", "feat: x"];
    expect(others.filter((title) => isRepair({ title, bugLabel: false }))).toEqual([]);
    expect([isRepair({ title: "x", bugLabel: true }), isRepair({ title: "chore(deps): x", bugLabel: true })]).toEqual([true, false]);
  });

  it("is traced when merged in the period and not too large, the newest first, and the rest is counted", () => {
    const files = Array.from({ length: 51 }, (_, index) => `src/${String(index)}.ts`);
    const people = [
      ...[fix(1, 1), fix(2, 2, { files: files.slice(1) }), fix(3, 3, { files }), fix(4, -1), fix(5, 0, { mergedAt: null })],
      pr({ number: 6, mergedAt: day(1) }),
    ];
    const asked = repairsToTrace(people, window);
    expect([asked.traced.map(({ number }) => number), asked.all, asked.large, asked.older]).toEqual([[2, 1], 3, 1, 0]);
    const many = Array.from({ length: 103 }, (_, index) => fix(index, index / 10));
    const capped = repairsToTrace(many, window);
    expect([capped.traced.length, capped.traced[0]?.number, capped.traced.at(-1)?.number, capped.older]).toEqual([100, 102, 3, 3]);
  });
});

describe("the lines a diff replaced", () => {
  const file = (patch: string, over = {}) => ({ filename: "src/a.ts", changes: 1, patch, ...over });
  const texts = (...patches: string[]): string[][] | undefined =>
    replacedLines(patches.map((patch) => file(patch)))?.map((entry) => entry.lines.map(({ text }) => text));

  it("have their number in the old file, over several hunks", () => {
    const patch = [
      ...["@@ -3,3 +3,3 @@ function a() {", " keep one", "-old two", "+new two", " keep three"],
      ...["@@ -40,2 +40,1 @@", "-old forty", " keep", "\\ No newline at end of file"],
    ].join("\n");
    expect(replacedLines([file(patch)])).toEqual([
      {
        path: "src/a.ts",
        lines: [
          { at: 4, text: "old two" },
          { at: 40, text: "old forty" },
        ],
      },
    ]);
  });

  it("belong to the old path of a renamed file", () => {
    expect(replacedLines([file("@@ -1 +1 @@\n-old one\n+new one", { previous_filename: "src/before.ts" })])).toMatchObject([{ path: "src/before.ts" }]);
  });

  it("leave out what is moved, indented anew, a comment, an import or only brackets", () => {
    const patch = ["@@ -1,9 +1,9 @@", "-  return moved;", "-// why", "- * more", '-import { a } from "a";', '-} from "b";', "-});", "-return gone;"].join("\n");
    expect(texts(patch, "@@ -1 +1 @@\n+    return moved;")).toEqual([["return gone;"]]);
    expect(texts("@@ -1,2 +1,1 @@\n-return twice;\n-return twice;\n+return twice;")).toEqual([["return twice;"]]);
    expect(texts("@@ -1,3 +1,0 @@\n-useValue();\n-- counter;\n-値を返す")).toEqual([["useValue();", "- counter;", "値を返す"]]);
    expect(texts("@@ -1 +1 @@\n+return added;")).toEqual([]);
  });

  it("are unknown when GitHub left out a diff, but not for a file that was only renamed", () => {
    const known = file("@@ -1 +1 @@\n-old one\n+new one");
    expect(replacedLines([known, { filename: "src/big.ts", changes: 9000 }])).toBeNull();
    expect(replacedLines([known, { filename: "src/b.ts", previous_filename: "src/c.ts", changes: 0 }])).toHaveLength(1);
  });

  it("are where they were in the old file, for generated diffs", () => {
    const random = seededRandom(4214);
    let removedInAll = 0;
    Array.from({ length: 300 }, () => {
      const from = 1 + random.below(50);
      const old = Array.from({ length: 1 + random.below(30) }, (_, index) => ({
        at: from + index,
        text: `old ${String(index)}`,
        isGone: random.fraction() < 0.3,
      }));
      const body = old.flatMap(({ text, isGone }) => [...(random.fraction() < 0.2 ? [`+new ${text}`] : []), `${isGone ? "-" : " "}${text}`]);
      const gone = old.filter(({ isGone }) => isGone).map(({ at, text }) => ({ at, text }));
      const found = replacedLines([file([`@@ -${String(from)},9 +1,9 @@`, ...body].join("\n"))]);
      expect(found?.flatMap((entry) => entry.lines)).toEqual(gone);
      removedInAll += gone.length;
    });
    expect(removedInAll).toBeGreaterThan(500);
  });
});

describe("the pull request a repair came after", () => {
  const after = (repair: PullRequest, replaced: ReplacedLine[]) => figuresOf([repair], [[repair.number, replaced]]).groups[0]?.followedBy[0]?.after;

  it("is the recent one that wrote most of the lines, the newest on a tie", () => {
    expect(after(fix(9, 30), [...lines(2, writer(1, 28)), ...lines(3, writer(2, 27)), ...lines(9, writer(3, 1))])).toBe(2);
    expect(after(fix(9, 30), [...lines(2, writer(1, 28)), ...lines(2, writer(2, 29))])).toBe(2);
  });

  it("merged before it and at most 21 days earlier", () => {
    expect(after(fix(9, 30), lines(1, writer(1, 9)))).toBe(1);
    expect(after(fix(9, 30), lines(1, { ...writer(1, 9), mergedAt: day(9) - 1 }))).toBeUndefined();
    expect(after(fix(9, 30), lines(1, writer(1, 30)))).toBeUndefined();
    expect(after(fix(9, 30), lines(1, writer(9, 29)))).toBeUndefined();
    expect(after(fix(9, 30), lines(1, null))).toBeUndefined();
  });

  it("wrote at least a fifth of them, those of older and unknown writers counted", () => {
    expect(after(fix(9, 30), [...lines(1, writer(1, 29)), ...lines(2, null), ...lines(2, writer(2, 1))])).toBe(1);
    expect(after(fix(9, 30), [...lines(1, writer(1, 29)), ...lines(3, null), ...lines(2, writer(2, 1))])).toBeUndefined();
  });
});

function generatedHistory(random: SeededRandom): { repairs: PullRequest[]; read: [number, ReplacedLine[]][] } {
  const repairs = Array.from({ length: 12 }, (_, index) => fix(index + 1, 1 + random.fraction() * 40));
  const known = [...repairs.map((one) => ({ ...writer(one.number, 0, one.title), mergedAt: one.mergedAt ?? 0 })), writer(50, 1), writer(51, 20)];
  const pick = (): Writer => random.pick(known);
  const read = repairs.map(({ number }): [number, ReplacedLine[]] => [number, Array.from({ length: 3 }, () => line(pick()))]);
  return { repairs, read };
}

const membersOf = (groups: RepairGroup[]): number[] => groups.flatMap(({ followedBy }) => followedBy.map(({ number }) => number));

function expectInOrder({ number, followedBy }: RepairGroup): void {
  followedBy.forEach(({ after, daysLater }, index) => {
    expect([number, ...followedBy.slice(0, index).map((earlier) => earlier.number)]).toContain(after);
    expect(daysLater).toBeGreaterThanOrEqual(0);
    expect(daysLater).toBeLessThanOrEqual(21);
  });
}

describe("the groups", () => {
  it("follow repairs of repairs back to one pull request, in the order they were merged", () => {
    const { groups, ...counts } = figuresOf(
      [fix(2, 3), fix(3, 4.5), fix(4, 4), fix(6, 11)],
      [
        [2, [...lines(3, writer(1, 1), "src/a.ts"), ...lines(4, writer(1, 1), "src/b.ts"), line(null)]],
        [3, lines(1, writer(2, 3, "fix: 2"))],
        [4, lines(2, writer(1, 1))],
        [6, lines(1, writer(5, 10))],
      ],
    );
    expect(groups.map(({ number, repairs, overDays, isRepair: wasRepair }) => [number, repairs, overDays, wasRepair])).toEqual([
      [1, 3, 3.5, false],
      [5, 1, 1, false],
    ]);
    expect(groups[0]?.followedBy.map(({ number, after, daysLater }) => [number, after, daysLater])).toEqual([[2, 1, 2], [4, 1, 3], [3, 2, 1.5]]); // prettier-ignore
    expect(groups[0]?.followedBy[0]).toMatchObject({ lines: 7, ofLines: 8, files: ["src/b.ts", "src/a.ts"] });
    expect(counts).toMatchObject({ repairs: 4, replacingLines: 4, afterRecentPr: 4, afterRecentRepair: 1, shareAfterRecentRepair: 0.25, groupsFound: 2 });
  });

  it("can begin with a fix or a revert from before the period", () => {
    const origins = ["fix: old", 'Revert "x"', "feat: old"].map((title) => figuresOf([fix(2, 3)], [[2, lines(1, writer(1, -2, title))]]).groups[0]?.isRepair);
    expect(origins).toEqual([true, true, false]);
  });

  it("are listed up to ten, with fifteen repairs each, and all of them counted", () => {
    const repairs = Array.from({ length: 27 }, (_, index) => fix(100 + index, 2 + index / 10));
    const read = repairs.map(({ number }, index): [number, ReplacedLine[]] => [number, lines(1, writer(index < 16 ? 1 : index, 1))]);
    const figures = figuresOf(repairs, read);
    expect([figures.groupsFound, figures.groups.length, figures.groups[0]?.repairs, figures.groups[0]?.followedBy.length]).toEqual([12, 10, 16, 15]);
  });

  it("tell what replaced nothing from what could not be read, and leave both out of the shares", () => {
    const read: [number, ReplacedLine[] | null][] = [[1, []], [2, null], [3, lines(1, null)], [4, lines(1, writer(9, 3))]]; // prettier-ignore
    const figures = figuresOf([fix(1, 1), fix(2, 2), fix(3, 3), fix(4, 4), fix(5, 5)], read, "gone");
    expect(figures).toMatchObject({ replacingNothing: 1, unread: 2, unreadBecause: "gone", replacingLines: 2, shareAfterRecentPr: 0.5 });
    expect(figuresOf([], [])).toMatchObject({ repairs: 0, shareAfterRecentPr: null, groups: [] });
  });

  it("hold every linked repair once, each after one merged before it, for generated histories", () => {
    const random = seededRandom(42140);
    let linked = 0;
    Array.from({ length: 200 }, () => {
      const { repairs, read } = generatedHistory(random);
      const { groups, afterRecentPr } = figuresOf(repairs, read);
      const members = membersOf(groups);
      if (groups.length < 10) expect(members).toHaveLength(afterRecentPr);
      expect(new Set(members).size).toBe(members.length);
      groups.forEach(expectInOrder);
      linked += members.length;
    });
    expect(linked).toBeGreaterThan(500);
  });
});

describe("reading who wrote the lines", () => {
  const node = (number: number, mergedAt: string | null, over = {}) => ({
    ...{ number, title: `feat: ${String(number)}`, mergedAt, repository: { nameWithOwner: "Octo/Hello" } },
    ...{ labels: { nodes: [] }, closingIssuesReferences: { nodes: [] }, ...over },
  });
  const COMMITS: Record<string, unknown[]> = {
    c1: [node(5, null), node(7, "2026-06-03T00:00:00Z"), node(6, "2026-06-02T00:00:00Z")],
    c2: [node(8, "2026-06-01T00:00:00Z", { repository: { nameWithOwner: "fork/hello" } })],
  };
  const patch = "@@ -1,3 +1,1 @@\n-first line\n keep\n-third line";
  const answers = (over: { files?: unknown[]; failOn?: string } = {}) => {
    const calls: string[][] = [];
    const gh = async (args: string[]): Promise<string> => {
      calls.push(args);
      const all = args.join(" ");
      if (over.failOn !== undefined && all.includes(over.failOn)) throw new Error("HTTP 404");
      const compared = { merge_base_commit: { sha: "m" }, files: over.files ?? [{ filename: "src/a.ts", changes: 2, patch }] };
      if (all.includes("/compare/")) return JSON.stringify(compared);
      const passed = args.filter((arg) => /^v\d+=/.test(arg)).map((arg) => arg.slice(arg.indexOf("=") + 1));
      const ranges = [
        { startingLine: 3, endingLine: 9, commit: { oid: "c2" } },
        { startingLine: 1, endingLine: 2, commit: { oid: "c1" } },
      ];
      const aliased = (value: (item: string) => unknown) => Object.fromEntries(passed.map((item, index) => [`a${String(index)}`, value(item)]));
      const repository = all.includes("blame(")
        ? { object: aliased(() => ({ ranges })) }
        : aliased((commit) => ({ associatedPullRequests: { nodes: COMMITS[commit] } }));
      return JSON.stringify({ data: { repository } });
    };
    return { gh, calls };
  };
  const asked = (number: number) => ({ number, baseId: `b${String(number)}`, headId: `h${String(number)}` });

  it("takes the line history at the merge base and the pull request that brought the commit in first", async () => {
    const { gh, calls } = answers();
    const { read, problem } = await readReplacedLines({ repo: "octo/hello", prs: [asked(9)], gh });
    expect(read.get(9)).toEqual([
      { path: "src/a.ts", text: "first line", writer: { number: 6, title: "feat: 6", bugLabel: false, mergedAt: Date.parse("2026-06-02T00:00:00Z") } },
      { path: "src/a.ts", text: "third line", writer: null },
    ]);
    expect(problem).toBeNull();
    expect(calls[0]).toContain("repos/octo/hello/compare/b9...h9?per_page=1");
    expect(calls[1]).toEqual(expect.arrayContaining(["at=m", "v0=src/a.ts"]));
    calls.forEach((args) => expect(args.slice(0, 3)).toEqual(["api", "--hostname", "github.com"]));
  });

  it("knows a writer that is a fix by its label or that of the issue it closed", async () => {
    const bug = { nodes: [{ name: "bug" }] };
    const labelled = [{ labels: bug }, { closingIssuesReferences: { nodes: [{ labels: bug }] } }];
    const seen = await Promise.all(
      labelled.map(async (over) => {
        const { gh } = answers();
        const withLabel = async (args: string[]): Promise<string> =>
          args.join(" ").includes("associatedPullRequests")
            ? JSON.stringify({
                data: {
                  repository: {
                    a0: { associatedPullRequests: { nodes: [node(6, "2026-06-02T00:00:00Z", over)] } },
                    a1: { associatedPullRequests: { nodes: [] } },
                  },
                },
              })
            : gh(args);
        return (await readReplacedLines({ repo: "octo/hello", prs: [asked(9)], gh: withLabel })).read.get(9)?.[0]?.writer?.bugLabel;
      }),
    );
    expect(seen).toEqual([true, true]);
  });

  it("asks for source files only, and for nothing more when none was replaced", async () => {
    const { gh, calls } = answers({
      files: [
        { filename: "docs/a.md", changes: 2, patch },
        { filename: "yarn.lock", changes: 9000 },
      ],
    });
    expect((await readReplacedLines({ repo: "octo/hello", prs: [asked(9)], gh })).read.get(9)).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it("goes on when one cannot be read, and says why", async () => {
    const { gh } = answers({ failOn: "b2...h2" });
    const { read, problem } = await readReplacedLines({ repo: "octo/hello", prs: [asked(1), asked(2), asked(3)], gh });
    expect([...read].map(([number, found]) => [number, found?.length ?? null])).toEqual([[1, 2], [2, null], [3, 2]]); // prettier-ignore
    expect(problem).toContain("HTTP 404");
    const noWriters = await readReplacedLines({ repo: "octo/hello", prs: [asked(1)], gh: answers({ failOn: "associatedPullRequests" }).gh });
    expect(noWriters.read.get(1)).toBeNull();
    const large = await readReplacedLines({ repo: "octo/hello", prs: [asked(1)], gh: answers({ files: [{ filename: "src/a.ts", changes: 9000 }] }).gh });
    expect(large).toMatchObject({ problem: expect.stringContaining("large file") });
  });

  it("asks in parts when there are many files, and pairs each with its own answer", async () => {
    const files = Array.from({ length: 23 }, (_, index) => ({ filename: `src/${String(index)}.ts`, changes: 2, patch }));
    const { gh, calls } = answers({ files });
    const { read } = await readReplacedLines({ repo: "octo/hello", prs: [asked(9)], gh });
    expect(calls.filter((args) => args.join(" ").includes("blame("))).toHaveLength(3);
    expect(read.get(9)?.map(({ path }) => path)).toEqual(files.flatMap(({ filename }) => [filename, filename]));
  });

  it("stops when it is told to", async () => {
    const stop = new AbortController();
    stop.abort();
    const { gh } = answers({ failOn: "compare" });
    await expect(readReplacedLines({ repo: "octo/hello", prs: [asked(1)], gh, signal: stop.signal })).rejects.toThrow("404");
  });
});

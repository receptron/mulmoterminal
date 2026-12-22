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

  it("find a moved line in its own file before another one, in either order", () => {
    const files = [
      file("@@ -1 +1 @@\n-return null;", { filename: "src/a.ts" }),
      file("@@ -1,2 +1,2 @@\n-return null;\n-throw error;\n+return null;\n+throw error;", { filename: "src/b.ts" }),
    ];
    const deleted = [{ path: "src/a.ts", lines: [{ at: 1, text: "return null;" }] }];
    expect([replacedLines(files), replacedLines(files.toReversed())]).toEqual([deleted, deleted]);
  });

  it("count every copy as moved when fewer of them come back in another file, in any order", () => {
    const removed = (name: string) => file("@@ -1,2 +1,1 @@\n-return null;\n-throw error;\n+throw other;", { filename: `src/${name}.ts` });
    const files = [removed("a"), removed("b"), file("@@ -0,0 +1 @@\n+return null;", { filename: "src/c.ts" })];
    const left = (order: number[]) => replacedLines(order.flatMap((index) => files[index] ?? []))?.toSorted((x, y) => x.path.localeCompare(y.path));
    const changed = ["src/a.ts", "src/b.ts"].map((path) => ({ path, lines: [{ at: 2, text: "throw error;" }] }));
    [[0, 1, 2], [1, 0, 2], [2, 1, 0], [1, 2, 0]].forEach((order) => expect(left(order)).toEqual(changed)); // prettier-ignore
  });

  it("know a comment or import over several lines, as far as the diff shows it", () => {
    const old = (...lines: string[]): string => ["@@ -1,9 +1,1 @@", ...lines.map((text) => (text.startsWith(" ") ? text : `-${text}`))].join("\n");
    const only = (path: string, ...lines: string[]) =>
      replacedLines([file(old(...lines), { filename: path })])?.flatMap((entry) => entry.lines.map(({ text }) => text));
    expect(only("a.ts", "import {", "parseConfig,", '} from "./x";', "/* why", "explanation here", "*/", "#enabled = false;")).toEqual(["#enabled = false;"]);
    expect(only("a.ts", " import type {", "Config,", "useConfig();")).toEqual([]);
    expect(only("a.ts", "useConfig();", "Config,", "type Other,", '} from "./x";', "after();")).toEqual(["useConfig();", "after();"]);
    expect(only("a.ts", "charge(order);", " const amount = price; /* in cents", "before taxes */", "return ok;")).toEqual(["charge(order);", "return ok;"]);
    expect(only("a.ts", "charge(order);", " const word = /\\w*/", 'glob("src/*");', "return ok;")).toEqual(["charge(order);", 'glob("src/*");', "return ok;"]);
    expect(only("a.py", "from x import (", "    name,", ")", "# why", "run_it()")).toEqual(["run_it()"]);
    expect(only("a.go", "import (", '"fmt"', ")", "run()")).toEqual(["run()"]);
    expect(only("a.rs", "use std::{", "io::Read,", "};", "run();")).toEqual(["run();"]);
    expect(only("a.sql", "-- why", "select one")).toEqual(["select one"]);
  });

  it("do not take a line that was commented out for one that moved", () => {
    const body = "@@ -1,3 +1,5 @@\n-  charge(order);\n+  /* Disabled for now\n+    charge(order);\n+  */\n-  return ok;\n+  return pending;\n }";
    expect(texts(body)).toEqual([["charge(order);", "return ok;"]]);
    expect(texts("@@ -1 +0,0 @@\n-charge(order);", "@@ -1 +1,3 @@\n+/* off\n+charge(order);\n+*/")).toEqual([["charge(order);"]]);
  });

  it("compare the code of a line without the comment behind it", () => {
    const changed = (path: string, before: string, after: string) =>
      replacedLines([file(`@@ -1 +1 @@\n-${before}\n+${after}`, { filename: path })])?.flatMap((entry) => entry.lines.map(({ text }) => text));
    const count = "const count = items.length;";
    expect(changed("a.ts", `${count} // all`, `${count} // visible only`)).toEqual([]);
    expect(changed("a.ts", `${count} /* all */`, count)).toEqual([]);
    expect(changed("a.ts", count, `${count} /* all of`)).toEqual([]);
    expect(changed("a.py", "count = len(items)  # all", "count = len(items)")).toEqual([]);
    expect(changed("a.ts", `${count} // all`, "const count = items.size; // all")).toEqual([`${count} // all`]);
    expect(changed("a.ts", 'say("one // two");', 'say("one // three");')).toEqual(['say("one // two");']);
    expect(changed("a.ts", "run(/* id */ first);", "run( /* id */ second);")).toEqual(["run(/* id */ first);"]);
    expect(changed("a.ts", "run( /* id */ first);", "run( /* id */ second);")).toEqual(["run( /* id */ first);"]);
    expect(changed("a.ts", "resume: string | null; // the session's `id`", 'resume: string | null; // it\'s "gone"')).toEqual([]);
    expect(changed("a.ts", "}); // end handler", "});")).toEqual([]);
    expect(changed("a.sql", "select value -- old", "select value -- new")).toEqual([]);
    expect(changed("a.sh", 'say "$#" # old', 'say "$#" # new')).toEqual([]);
    expect(changed("a.css", "color: red; /* old */", "color: red; /* new */")).toEqual([]);
    expect(changed("a.ts", 'get("http://one");', 'get("http://two");')).toEqual(['get("http://one");']);
    expect(changed("a.css", "src: url(http://one);", "src: url(http://two);")).toEqual(["src: url(http://one);"]);
    expect(changed("a.yml", "url: http://one", "url: http://two")).toEqual(["url: http://one"]);
    expect(changed("a.ts", "const at = /\\/\\//; // old", "const at = /\\/\\/x/; // old")).toEqual(["const at = /\\/\\//; // old"]);
    expect(changed("a.py", "half = total // 2", "half = total // 3")).toEqual(["half = total // 2"]);
  });

  it("see a changed comment as no change and a changed string as one, for generated lines", () => {
    const random = seededRandom(42141);
    const languages = [["a.ts", "//"], ["a.py", "#"], ["a.sql", "--"]] as const; // prettier-ignore
    const strings = ['"a // b # c -- d"', "'/* x'", '"it\'s"', '"\\" // x"'];
    const words = ["alpha", "beta(1)", "+", "gamma[2]"];
    const wordsOf = (): string => Array.from({ length: 4 }, () => random.pick(words)).join(" ");
    Array.from({ length: 500 }, () => {
      const [path, mark] = random.pick(languages);
      const line = (string: string, comment: string): string => `delta ${string} ${tail} ${mark} ${comment}`;
      const tail = wordsOf();
      const string = random.pick(strings);
      const edited = (before: string, after: string) => replacedLines([file(`@@ -1 +1 @@\n-${before}\n+${after}`, { filename: path })]);
      expect(edited(line(string, `it's "old`), line(string, `\`new ${wordsOf()}`))).toEqual([]);
      expect(edited(line(string, "same"), line(`${string}.x`, "same"))).toHaveLength(1);
    });
  });

  it("keep code that only looks like a comment or an import", () => {
    const code = [
      "#field = 1;",
      "--counter;",
      "export const a = {",
      "export class Foo {",
      "export function run() {",
      'import("./x");',
      "use(thing);",
      "using (var x = y) {",
      'run("ls /*.log");',
      "after();",
    ];
    expect(texts(["@@ -1,10 +1,0 @@", ...code.map((text) => `-${text}`)].join("\n"))).toEqual([code]);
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
    expect([figures.groupsFound, figures.groups.length, figures.groups[0]?.repairs]).toEqual([12, 10, 16]);
    expect(membersOf(figures.groups.slice(0, 1))).toEqual(repairs.slice(0, 15).map(({ number }) => number));
    const inFiles = [["a", 1], ["b", 4], ["c", 2], ["d", 3]] as const; // prettier-ignore
    const spread = inFiles.flatMap(([name, count]) => lines(count, writer(1, 1), name));
    expect(figuresOf([fix(2, 3)], [[2, spread]]).groups[0]?.followedBy[0]?.files).toEqual(["b", "d", "c"]);
  });

  it("name both pull requests of a link with their dates, and say what was left out of the search", () => {
    const large = [fix(20, 1), fix(21, 1)].map((one) => ({ ...one, files: Array.from({ length: 51 }, (_, index) => `src/${String(index)}.ts`) }));
    const old = Array.from({ length: 103 }, (_, index) => fix(100 + index, 5 + index / 100));
    const { groups, ...figures } = figuresOf([...large, ...old], [[202, lines(1, writer(1, 1))]]);
    expect(figures).toMatchObject({ repairs: 105, largeLeftOut: 2, olderLeftOut: 3, withinDays: 21 });
    const at = (days: number): string => new Date(day(days)).toISOString();
    const link = { number: 202, title: "fix: 202", mergedAt: at(6.02), after: 1, daysLater: 5, lines: 1, ofLines: 1, files: ["src/a.ts"] };
    expect(groups).toEqual([{ number: 1, title: "feat: 1", mergedAt: at(1), isRepair: false, repairs: 1, overDays: 5, followedBy: [link] }]);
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
  const list = (nodes: unknown[], totalCount = nodes.length) => ({ totalCount, nodes });
  // Not the name the reader is asked for: GitHub answers under the one the repository has now.
  const moved = { nameWithOwner: "octo/renamed" };
  const node = (number: number, mergedAt: string | null, over = {}) => ({
    ...{ number, title: `feat: ${String(number)}`, mergedAt, repository: moved },
    ...over,
  });
  const associated = (...nodes: unknown[]) => ({ repository: moved, associatedPullRequests: list(nodes) });
  const patch = "@@ -1,3 +1,1 @@\n-first line\n keep\n-third line";
  const file = (filename: string) => ({ filename, changes: 2, patch });
  const asked = (number: number) => ({ number, mergedAt: day(10), baseId: `b${String(number)}`, headId: `h${String(number)}` });

  interface World {
    files?: (head: string) => unknown[];
    /** The PRs of a commit, which is named by its file and range, as in "src/a.ts:1". */
    commit?: (id: string) => unknown;
    marks?: (number: string) => unknown;
    before?: (call: string, signal?: AbortSignal) => Promise<void> | void;
  }
  const world = ({
    files = () => [file("src/a.ts")],
    commit = () => associated(node(6, "2026-06-02T00:00:00Z")),
    marks = () => ({ labels: list([]), closingIssuesReferences: list([]) }),
    before = () => {},
  }: World = {}) => {
    const calls: string[][] = [];
    const passed = (args: string[]): string[] => args.filter((arg) => /^v\d+=/.test(arg)).map((arg) => arg.slice(arg.indexOf("=") + 1));
    const aliased = (items: string[], value: (item: string) => unknown) => Object.fromEntries(items.map((item, index) => [`a${String(index)}`, value(item)]));
    const ranges = (path: string) => ({ ranges: [[3, 9], [1, 2]].map(([startingLine, endingLine]) => ({ startingLine, endingLine, commit: { oid: `${path}:${String(startingLine)}` } })) }); // prettier-ignore
    const gh = async (args: string[], signal?: AbortSignal): Promise<string> => {
      calls.push(args);
      const all = args.join(" ");
      await before(all, signal);
      const head = /\.\.\.(\w+)/.exec(all)?.[1];
      if (head !== undefined) return JSON.stringify({ merge_base_commit: { sha: `m-${head}` }, files: files(head) });
      if (all.includes("pullRequest(number")) return JSON.stringify({ data: { repository: aliased(passed(args), marks) } });
      const repository = all.includes("blame(") ? { object: aliased(passed(args), ranges) } : aliased(passed(args), commit);
      return JSON.stringify({ data: { repository } });
    };
    return { gh, calls };
  };
  const read = async (prs: number[], over: World = {}) => {
    const { gh, calls } = world(over);
    return { ...(await readReplacedLines({ repo: "octo/hello", prs: prs.map(asked), gh })), calls };
  };

  it("takes the line history at the merge base and the pull request that brought the commit in first", async () => {
    const commits: Record<string, unknown> = {
      "src/a.ts:1": associated(node(5, null), node(7, "2026-06-03T00:00:00Z"), node(6, "2026-06-02T00:00:00Z")),
      "src/a.ts:3": associated(node(8, "2026-06-01T00:00:00Z", { repository: { nameWithOwner: "fork/hello" } })),
    };
    const { read: found, problem, calls } = await read([9], { commit: (id) => commits[id] });
    expect(found.get(9)).toEqual([
      { path: "src/a.ts", text: "first line", writer: { number: 6, title: "feat: 6", bugLabel: false, mergedAt: Date.parse("2026-06-02T00:00:00Z") } },
      { path: "src/a.ts", text: "third line", writer: null },
    ]);
    expect(problem).toBeNull();
    expect(calls[0]).toContain("repos/octo/hello/compare/b9...h9?per_page=1");
    expect(calls[1]).toEqual(expect.arrayContaining(["at=m-h9", "v0=src/a.ts"]));
    calls.forEach((args) => expect(args.slice(0, 3)).toEqual(["api", "--hostname", "github.com"]));
  });

  it("knows a writer that is a fix by its label or that of the issue it closed", async () => {
    const bug = { labels: list([{ name: "bug" }]) };
    const none = { labels: list([]), closingIssuesReferences: list([]) };
    const marks: Record<string, unknown> = { 21: { ...none, ...bug }, 22: { ...none, closingIssuesReferences: list([{ labels: list([]) }, bug]) }, 23: none };
    const { read: found, calls } = await read([1, 2, 3], {
      files: (head) => [file(`src/${head}.ts`)],
      commit: (id) => associated(node(20 + Number(/h(\d)/.exec(id)?.[1]), "2026-06-02T00:00:00Z")),
      marks: (number) => marks[number],
    });
    expect([...found.values()].map((lines) => lines?.map((one) => one.writer?.bugLabel))).toEqual([[true, true], [true, true], [false, false]]); // prettier-ignore
    expect(calls.at(-1)).toEqual(expect.arrayContaining(["v0=21", "v1=22", "v2=23"]));
    expect(calls.at(-1)?.join(" ")).toContain("$v0:Int!");
    const before = (call: string): void => {
      if (call.includes("pullRequest(number")) throw new Error("HTTP 502");
    };
    expect((await read([1], { before })).read.get(1)).toBeNull();
  });

  it("finds the writer among the many open branches that hold its commit", async () => {
    const open = Array.from({ length: 60 }, (_, index) => node(100 + index, null));
    const { read: found, calls } = await read([1], { commit: () => associated(...open, node(6, "2026-06-02T00:00:00Z")) });
    expect(found.get(1)?.map((one) => one.writer?.number)).toEqual([6, 6]);
    expect(calls[2]?.join(" ")).toContain("associatedPullRequests(first:100)");
  });

  it("asks for source files only, and for nothing more when none was replaced", async () => {
    const { read: found, calls } = await read([9], { files: () => [file("docs/a.md"), { filename: "yarn.lock", changes: 9000 }] });
    expect([found.get(9), calls.length]).toEqual([[], 1]);
  });

  it("goes on when one cannot be read, and says why", async () => {
    const before = (call: string): void => {
      if (call.includes("b2...h2")) throw new Error("HTTP 404");
    };
    const { read: found, problem } = await read([1, 2, 3], { before });
    expect([...found].map(([number, lines]) => [number, lines?.length ?? null])).toEqual([[1, 2], [2, null], [3, 2]]); // prettier-ignore
    expect(problem).toContain("HTTP 404");
    expect((await read([1], { files: () => [{ filename: "src/a.ts", changes: 9000 }] })).problem).toContain("large file");
  });

  it("does not quote an answer it cannot read, which may be code", async () => {
    const { read: found, problem } = await readReplacedLines({ repo: "octo/hello", prs: [asked(1)], gh: async () => '{"patch":PRIVATE_LINE}' });
    expect([found.get(1), problem?.includes("PRIVATE"), problem?.includes("not complete")]).toEqual([null, false, true]);
  });

  it("leaves unread only the fixes whose writer GitHub does not tell", async () => {
    const files = (head: string): unknown[] => [file(`src/${head}.ts`)];
    const unknown: Record<string, unknown> = {
      "src/h1.ts:1": null,
      "src/h2.ts:3": { associatedPullRequests: list([node(6, "2026-06-02T00:00:00Z")], 101) },
    };
    const { read: found, problem } = await read([1, 2, 3], { files, commit: (id) => (id in unknown ? unknown[id] : associated()) });
    expect([...found].map(([number, lines]) => [number, lines?.length ?? null])).toEqual([[1, null], [2, null], [3, 2]]); // prettier-ignore
    expect(problem).toContain("did not say who wrote");
  });

  it("asks again for what a failed call was about, and keeps to its limit of calls at once", async () => {
    const files = (head: string): unknown[] => Array.from({ length: 13 }, (_, index) => file(`src/${head}-${String(index)}.ts`));
    const prs = Array.from({ length: 12 }, (_, index) => index + 1);
    const flight = { now: 0, most: 0 };
    const failed = new Set<string>();
    const before = async (call: string): Promise<void> => {
      flight.now += 1;
      flight.most = Math.max(flight.most, flight.now);
      await new Promise((resolve) => setTimeout(resolve, 2));
      flight.now -= 1;
      const isLookUp = !call.includes("blame(") && !call.includes("/compare/");
      if (!isLookUp || (call.match(/ v\d+=/g) ?? []).length <= 10 || failed.has(call)) return;
      failed.add(call);
      throw new Error("HTTP 502");
    };
    const { read: found, problem } = await read(prs, { files, before });
    expect([[...found.values()].every((lines) => lines?.length === 26), problem, flight.most]).toEqual([true, null, 6]);
    expect(failed.size).toBeGreaterThan(10);
  });

  it("gives the reason that stayed, not one that a second call got over", async () => {
    const calls = { failed: 0 };
    const before = (call: string): void => {
      if (call.includes("associatedPullRequests") && calls.failed++ === 0) throw new Error("HTTP 502");
    };
    const commit = (id: string): unknown => (id.includes("h1") ? null : associated(node(6, "2026-06-02T00:00:00Z")));
    const { read: found, problem } = await read([1, 2], { files: (head) => [file(`src/${head}.ts`)], before, commit });
    expect([found.get(1), found.get(2)?.length, problem]).toEqual([null, 2, "GitHub did not say who wrote some of the lines"]);
    const { problem: lasting } = await read([1], { before: (call) => { if (call.includes("associatedPullRequests")) throw new Error("HTTP 502"); } }); // prettier-ignore
    expect(lasting).toContain("HTTP 502");
  });

  it("uses what gh prints for the others when GitHub cannot answer for one", async () => {
    const withPart = (missing: string) => {
      const { gh } = world({
        files: (head) => [file(`src/${head}.ts`)],
        commit: (id) => (id.includes(missing) ? null : associated(node(20 + Number(/h(\d)/.exec(id)?.[1]), "2026-06-02T00:00:00Z"))),
        marks: (number) => (missing === number ? null : { labels: list([]), closingIssuesReferences: list([]) }),
      });
      return async (args: string[], signal?: AbortSignal): Promise<string> => {
        const stdout = await gh(args, signal);
        if (/"a\d":null/.test(stdout)) throw Object.assign(new Error("exit 1"), { stdout });
        return stdout;
      };
    };
    const found = await readReplacedLines({ repo: "octo/hello", prs: [asked(1), asked(2)], gh: withPart("h1") });
    expect([...found.read].map(([number, lines]) => [number, lines?.length ?? null])).toEqual([[1, null], [2, 2]]); // prettier-ignore
    const withoutMarks: World["marks"] = (number) => (number === "21" ? null : { labels: list([]), closingIssuesReferences: list([]) });
    const byFix: World["commit"] = (id) => associated(node(20 + Number(/h(\d)/.exec(id)?.[1]), "2026-06-02T00:00:00Z"));
    const marked = await read([1, 2], { files: (head) => [file(`src/${head}.ts`)], commit: byFix, marks: withoutMarks });
    expect([marked.read.get(1), marked.read.get(2)?.length]).toEqual([null, 2]);
    const refused = async (): Promise<string> => Promise.reject(Object.assign(new Error("rate limit"), { stdout: '{"message":"rate limit"}' }));
    expect((await readReplacedLines({ repo: "octo/hello", prs: [asked(1)], gh: refused })).problem).toContain("rate limit");
  });

  it("asks again for an item whose answer has a part missing, and leaves the others alone", async () => {
    const none = { labels: list([]), closingIssuesReferences: list([]) };
    const whole = (id: string): unknown => associated(node(20 + Number(/h(\d)/.exec(id)?.[1]), "2026-06-02T00:00:00Z"));
    const parts: { commit?: unknown; marks?: unknown }[] = [
      { commit: { associatedPullRequests: null } },
      { marks: { ...none, closingIssuesReferences: null } },
      { marks: { ...none, labels: null } },
      { marks: { ...none, closingIssuesReferences: list([{ labels: null }]) } },
    ];
    const outcomes = await Promise.all(
      parts.map(async (part) => {
        const { gh, calls } = world({
          files: (head) => [file(`src/${head}.ts`)],
          commit: (id) => (part.commit !== undefined && id.includes("h1") ? part.commit : whole(id)),
          marks: (number) => (part.marks !== undefined && number === "21" ? part.marks : none),
        });
        const partly = async (args: string[], signal?: AbortSignal): Promise<string> => {
          const answer: { data: { repository: Record<string, unknown> } } = JSON.parse(await gh(args, signal));
          const passed = args.filter((arg) => /^v\d+=/.test(arg));
          const isAsked = args.join(" ").includes(part.commit === undefined ? "pullRequest(number" : "associatedPullRequests");
          const bad = isAsked ? passed.flatMap((arg, index) => (/=21$|h1\.ts/.test(arg) ? [{ message: "failed", path: ["repository", `a${String(index)}`, "x"] }] : [])) : []; // prettier-ignore
          if (bad.length === 0) return JSON.stringify(answer);
          throw Object.assign(new Error("exit 1"), { stdout: JSON.stringify({ ...answer, errors: bad }) });
        };
        const { read: found, problem } = await readReplacedLines({ repo: "octo/hello", prs: [asked(1), asked(2)], gh: partly });
        const last = calls.at(-1)?.filter((arg) => /^v\d+=/.test(arg));
        return [found.get(1), found.get(2)?.[0]?.writer?.bugLabel, problem !== null, last?.some((arg) => /=22$/.test(arg))];
      }),
    );
    expect(outcomes.map((one) => one.slice(0, 3))).toEqual(parts.map(() => [null, false, true]));
    expect(outcomes.slice(1).map((one) => one[3])).toEqual([false, false, false]);
  });

  it("takes no line history that an error is about, though a part of it came", async () => {
    const { gh } = world({ files: (head) => [file(`src/${head}.ts`)] });
    const partly = async (args: string[], signal?: AbortSignal): Promise<string> => {
      const text = await gh(args, signal);
      if (!args.includes("v0=src/h1.ts") || !args.join(" ").includes("blame(")) return text;
      const stdout = text.replace(/\}$/, ',"errors":[{"message":"failed","path":["repository","object","a0","ranges",1]}]}');
      throw Object.assign(new Error("exit 1"), { stdout });
    };
    const { read: found, problem } = await readReplacedLines({ repo: "octo/hello", prs: [asked(1), asked(2)], gh: partly });
    expect([found.get(1), found.get(2)?.length, problem]).toEqual([null, 2, expect.stringContaining("no line history")]);
  });

  it("asks only for the commits that failed when it asks again", async () => {
    const seen = new Set<string>();
    const commit = (id: string): unknown => {
      const isFirst = !seen.has(id);
      seen.add(id);
      return id === "src/h1.ts:3" && isFirst ? null : associated(node(6, "2026-06-02T00:00:00Z"));
    };
    const { read: found, problem, calls } = await read([1, 2], { files: (head) => [file(`src/${head}.ts`)], commit });
    expect([found.get(1)?.length, found.get(2)?.length, problem]).toEqual([2, 2, null]);
    const wanted = calls.filter((args) => args.join(" ").includes("associatedPullRequests")).map((args) => args.filter((arg) => /^v\d+=/.test(arg)));
    expect([wanted[0]?.length, wanted.slice(1)]).toEqual([4, [["v0=src/h1.ts:3"]]]);
  });

  it("relies on nothing of an answer with an error that names no item", async () => {
    const { gh } = world();
    const failing = async (args: string[]): Promise<string> => {
      const text = await gh(args);
      return args.join(" ").includes("associatedPullRequests") ? text.replace(/\}$/, ',"errors":[{"message":"too complex"}]}') : text;
    };
    const { read: found, problem } = await readReplacedLines({ repo: "octo/hello", prs: [asked(1)], gh: failing });
    expect([found.get(1), problem]).toEqual([null, expect.stringContaining("too complex")]);
  });

  it("asks nothing about a writer that cannot precede the fix, such as one merged later", async () => {
    const at: Record<string, string> = { "src/a.ts:1": "2026-07-20T00:00:00Z", "src/a.ts:3": "2026-05-01T00:00:00Z" };
    const { read: found, calls } = await read([1], { commit: (id) => associated(node(6, at[id] ?? null)) });
    expect(found.get(1)?.map((one) => one.writer)).toEqual([null, null]);
    expect(calls.filter((args) => args.join(" ").includes("pullRequest(number"))).toEqual([]);
  });

  it("binds every alias of a query to its own variable", async () => {
    const files = [file("src/a.ts"), file("src/b.ts")];
    const { calls } = await read([1], { files: () => files, commit: (id) => associated(node(id.includes("a.ts") ? 2 : 3, "2026-06-02T00:00:00Z")) });
    const [, history, commits, marks] = calls.map((args) => args.join(" "));
    expect(history).toMatch(/object\(oid:\$at\).* a1:blame\(path:\$v1\)/);
    expect(history).toContain("$at:GitObjectID!");
    expect(history).toContain("a0:blame(path:$v0){ranges{startingLine endingLine commit{oid}}}");
    expect(commits).toContain("repository{nameWithOwner} associatedPullRequests(first:100){totalCount nodes{number title mergedAt repository{nameWithOwner}}}");
    const labels = "labels(first:20){totalCount nodes{name}}";
    expect(marks).toContain(`a0:pullRequest(number:$v0){${labels} closingIssuesReferences(first:10){totalCount nodes{${labels}}}}`);
    expect(commits).toMatch(/a0:object\(expression:\$v0\).* a1:object\(expression:\$v1\)/);
    expect(marks).toMatch(/a0:pullRequest\(number:\$v0\).* a1:pullRequest\(number:\$v1\)/);
  });

  it("passes text as text and numbers as numbers, with the repository the query names", async () => {
    const { calls } = await read([1]);
    const variables = calls.slice(1).map((args) => args.flatMap((arg, index) => (/^(?!query=)\w+=/.test(arg) ? [`${String(args[index - 1])} ${arg}`] : [])));
    const named = ["-f owner=octo", "-f name=hello"];
    expect(variables).toEqual([
      [...named, "-f at=m-h1", "-f v0=src/a.ts"],
      [...named, "-f v0=src/a.ts:1", "-f v1=src/a.ts:3"],
      [...named, "-F v0=6"],
    ]);
    calls.slice(1).forEach((args) => expect(args.join(" ")).toContain("{repository(owner:$owner,name:$name){"));
    expect(calls.slice(1).map((args) => /query\([^)]*\$v0:(\w+!)/.exec(args.join(" "))?.[1])).toEqual(["String!", "String!", "Int!"]);
  });

  it("pairs every answer with its own file, commit and fix, whatever order they come in", async () => {
    const files = (head: string): unknown[] => Array.from({ length: 12 }, (_, index) => file(`src/${head}-${String(index)}.ts`));
    const numberOf = (id: string): number => Number(/h(\d+)-/.exec(id)?.[1]) * 1000 + Number(/-(\d+)/.exec(id)?.[1]) * 10 + Number(/:(\d)/.exec(id)?.[1]);
    const flight = { now: 0, most: 0, calls: 0 };
    const before = async (): Promise<void> => {
      flight.now += 1;
      flight.calls += 1;
      flight.most = Math.max(flight.most, flight.now);
      await new Promise((resolve) => setTimeout(resolve, (flight.calls * 7) % 5));
      flight.now -= 1;
    };
    const prs = Array.from({ length: 9 }, (_, index) => index + 1);
    const { read: found, calls } = await read(prs, { files, before, commit: (id) => associated(node(numberOf(id), "2026-06-02T00:00:00Z")) });
    prs.forEach((number) => {
      const lines = found.get(number) ?? [];
      expect(lines).toHaveLength(24);
      lines.forEach(({ path, text, writer: by }) => expect(by?.number).toBe(numberOf(`${path}:${text === "first line" ? "1" : "3"}`)));
      expect(lines.every(({ path }) => path.startsWith(`src/h${String(number)}-`))).toBe(true);
    });
    expect(flight.most).toBe(6);
    expect(calls.filter((args) => args.join(" ").includes("blame("))).toHaveLength(18);
    expect(calls.filter((args) => args.join(" ").includes("associatedPullRequests"))).toHaveLength(9);
  });

  it("stops when it is told to, and passes that on to every call", async () => {
    const stop = new AbortController();
    const seen: (AbortSignal | undefined)[] = [];
    const before = (call: string, signal?: AbortSignal): void => {
      seen.push(signal);
      if (!call.includes("associatedPullRequests")) return;
      stop.abort();
      throw new Error("aborted");
    };
    const { gh } = world({ before });
    await expect(readReplacedLines({ repo: "octo/hello", prs: [asked(1)], gh, signal: stop.signal })).rejects.toThrow("aborted");
    expect(seen).toEqual([stop.signal, stop.signal, stop.signal]);
  });
});

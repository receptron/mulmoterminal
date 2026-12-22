// @vitest-environment node
// Files that change together (#4207). Many pairs are tried at once, so the rules that keep a lucky one out
// matter as much as the ones that find a real one.
import { describe, expect, it } from "vitest";
import { couplingOf, togetherByLuck, type Coupling, type SizeGroup } from "../../../server/skills/mulmoterminal-repo-report/coupling.mjs";
import { codeFiles } from "../../../server/skills/mulmoterminal-repo-report/figures.mjs";
import { pullRequestOf, readPullRequests } from "../../../server/skills/mulmoterminal-repo-report/github.mjs";
import type { PullRequest } from "../../../server/skills/mulmoterminal-repo-report/turns.mjs";
import { DAY, h, pr, T0 } from "../../helpers/repoReport";
import { seededRandom, type SeededRandom } from "../../helpers/seededRandom";

const WINDOW = { since: h(0), until: h(24 * 400) };
const ROUTE = "server/routes/save.ts";
const FORM = "src/components/Save.vue";

/** One merged PR a day from the window's start, numbered from 1. */
const merged = (lists: string[][], over: Partial<PullRequest> = {}): PullRequest[] =>
  lists.map((files, index) => pr({ number: index + 1, files, mergedAt: T0 + index * DAY, endAt: T0 + index * DAY, ...over }));
const times = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index));
const unrelated = (count: number): string[][] => times(count, (index) => [`lib/unrelated${index}.ts`, `lib/other${index}.ts`]);
/** PRs of one file and another that is never seen again. */
const apart = (count: number, file: string): string[][] => times(count, (index) => [file, `lib/${file.length}/${index}.ts`]);
const together = (count: number): string[][] => times(count, () => [ROUTE, FORM]);
const couplingFor = (prs: PullRequest[]): Coupling => couplingOf(prs, WINDOW);
const namesOf = ({ pairs }: Coupling): string[][] => pairs.map(({ files }) => files.map(({ file }) => file));

describe("files that change together", () => {
  it("are listed with the share, its control and the PRs that show it", () => {
    const { pairs, ...rest } = couplingFor(merged([...together(7), [ROUTE], [ROUTE], [ROUTE], [FORM], ...unrelated(20)]));
    expect(rest).toEqual({ prs: 31, largePrsLeftOut: 0, filesCompared: 2, pairsFound: 1, pairsInSameFolder: 0 });
    expect(pairs).toEqual([
      {
        files: [
          { file: FORM, prs: 8, fixPrsWithoutOther: 0, fixExamples: [] },
          { file: ROUTE, prs: 10, fixPrsWithoutOther: 0, fixExamples: [] },
        ],
        ...{ sameFolder: false, together: 7, share: 0.88, atLeast: 0.53, byChance: 0.23, overDays: 6, examples: [7, 6, 5, 4, 3] },
      },
    ]);
  });

  it("say which fixes touched only one of the two", () => {
    const fixes = merged([[ROUTE], [ROUTE], [FORM], [ROUTE, FORM]], { title: "fix: x" }).map((one) => ({ ...one, number: one.number + 100 }));
    const [pair] = couplingFor([...merged([...together(8), [ROUTE], ...unrelated(20)]), ...fixes]).pairs;
    expect(pair?.files).toEqual([
      { file: FORM, prs: 10, fixPrsWithoutOther: 1, fixExamples: [103] },
      { file: ROUTE, prs: 12, fixPrsWithoutOther: 2, fixExamples: [102, 101] },
    ]);
  });

  it("name the last merged PRs, whatever their numbers, and no more than a few", () => {
    const backwards = (count: number, from: number, lists: string[][], over: Partial<PullRequest> = {}): PullRequest[] =>
      merged(lists, over).map((one, index) => ({ ...one, number: from + count - index }));
    const [pair] = couplingFor([...backwards(6, 100, together(6)), ...backwards(6, 200, apart(6, FORM), { title: "fix: x" }), ...merged(unrelated(20))]).pairs;
    expect(pair?.examples).toEqual([101, 102, 103, 104, 105]);
    expect(pair?.files.find(({ file }) => file === FORM)).toMatchObject({ fixPrsWithoutOther: 6, fixExamples: [201, 202, 203, 204, 205] });
  });

  it("are ordered by how sure the share is", () => {
    const pairOf = (name: string, both: number, alone: number): string[][] => [
      ...times(both, () => [`a/${name}.ts`, `b/${name}.ts`]),
      ...apart(alone, `a/${name}.ts`),
      ...apart(alone, `b/${name}.ts`),
    ];
    const found = namesOf(couplingFor(merged([...pairOf("weak", 8, 4), ...pairOf("sure", 12, 1), ...pairOf("few", 6, 0), ...unrelated(60)])));
    expect(found.map(([file]) => file)).toEqual(["a/sure.ts", "a/few.ts", "a/weak.ts"]);
  });

  it("come from the PRs merged in the period", () => {
    const early = merged(together(8)).map((one) => ({ ...one, mergedAt: h(-1) }));
    const open = merged(together(8)).map((one) => ({ ...one, mergedAt: null }));
    expect(couplingFor([...early, ...open, ...merged(unrelated(20))])).toMatchObject({ prs: 20, filesCompared: 0, pairs: [] });
  });

  it("are marked and listed last when they share a folder, however strong", () => {
    const [one, two] = ["src/save/a.ts", "src/save/b.ts"];
    const found = couplingFor(merged([...times(20, () => [one, two]), ...together(6), ...unrelated(20)]));
    expect(found).toMatchObject({ pairsFound: 2, pairsInSameFolder: 1, pairs: [{ sameFolder: false }, { sameFolder: true, together: 20 }] });
  });

  it("are listed up to a limit, and counted beyond it", () => {
    const found = couplingFor(merged([...times(20, (index) => times(6, () => [`a/x${index}.ts`, `b/x${index}.ts`])).flat(), ...unrelated(20)]));
    expect([found.pairsFound, found.pairs.length]).toEqual([20, 15]);
  });

  it("need enough PRs, and half of the less changed one's", () => {
    const three = [...together(3), ...apart(1, ROUTE), ...apart(1, FORM), ...unrelated(200)];
    expect(couplingFor(merged(three))).toMatchObject({ filesCompared: 2, pairs: [] });
    const half = (alone: number): string[][] => [...together(10), ...times(alone, () => [ROUTE]), ...times(alone, () => [FORM]), ...unrelated(200)];
    expect(couplingFor(merged(half(10))).pairs).toHaveLength(1);
    expect(couplingFor(merged(half(11))).pairs).toEqual([]);
  });
});

describe("what chance explains", () => {
  it("is everything about a file that is in every PR", () => {
    const { filesCompared, pairs } = couplingFor(merged(times(40, (index) => ["src/App.vue", `src/part${index % 4}/x.ts`])));
    expect([filesCompared, pairs]).toEqual([5, []]);
  });

  it("follows the size of the PRs, which hold any two files more easily when they are large", () => {
    const pool = times(48, (index) => `src/f${index}/x.ts`);
    const wide = times(8, (index) => pool.filter((_, place) => (place + index) % 8 !== 0));
    const { filesCompared, pairs } = couplingFor(merged([...wide, ...unrelated(100)]));
    expect([filesCompared, pairs]).toEqual([48, []]);
  });

  it("grows with the number of pairs that were tried", () => {
    const pair = [...together(4), ...apart(3, ROUTE), ...apart(3, FORM)];
    const alone = couplingFor(merged([...pair, ...unrelated(20)]));
    const inACrowd = couplingFor(merged([...pair, ...times(20, (index) => [`lib/known${index % 5}.ts`, `lib/other${index}.ts`])]));
    expect([alone.prs, alone.filesCompared, alone.pairsFound]).toEqual([30, 2, 1]);
    expect([inACrowd.prs, inACrowd.filesCompared, inACrowd.pairsFound]).toEqual([30, 7, 0]);
  });

  it("compares small PRs with those of their own size only", () => {
    // Twenty of the 25 seven-file PRs hold each file, independently: a 5 by 5 grid, four rows by four columns.
    const batches = times(25, (index) => {
      const both = [...(index % 5 < 4 ? [ROUTE] : []), ...(index < 20 ? [FORM] : [])];
      return [...both, ...times(7 - both.length, (place) => `lib/${index}/${place}.ts`)];
    });
    const routine = times(100, (index) => times(4, (place) => `lib/small${index}/${place}.ts`));
    expect(couplingFor(merged([...batches, ...routine]))).toMatchObject({ filesCompared: 2, pairs: [] });
  });

  it("takes wide PRs of about one size together, since hardly two have the same", () => {
    const wide = times(8, (index) => [
      ...(index < 4 ? [ROUTE, FORM] : ["lib/a.ts", `lib/b${index}.ts`]),
      ...times(6 + (index % 4), (place) => `lib/${index}/${place}.ts`),
    ]);
    expect(couplingFor(merged(wide)).pairs).toMatchObject([{ together: 4, share: 1, byChance: 0.5 }]);
  });

  it("is not charged for files that were never changed with another", () => {
    const pair = [...together(4), ...unrelated(8)];
    const singles = times(32, (index) => [`lib/single${index % 8}.ts`]);
    expect([couplingFor(merged(pair)), couplingFor(merged([...pair, ...singles]))]).toMatchObject(times(2, () => ({ filesCompared: 2, pairsFound: 1 })));
  });

  it("is all there is to two files that are mostly in wide PRs, and meet there no more than they must", () => {
    const wide = times(25, (index) => [
      ...(index < 20 ? [ROUTE] : []),
      ...(index >= 4 && index < 24 ? [FORM] : []),
      ...times(index < 4 || index >= 20 ? 9 : 8, (place) => `lib/${index}/${place}.ts`),
    ]);
    const singles = times(250, (index) => [`lib/single${index}.ts`]);
    expect(couplingFor(merged([...wide, ...singles]))).toMatchObject({ filesCompared: 2, pairs: [] });
  });

  it("does not hide two files that are in the same wide PRs and in none of the others", () => {
    const wide = times(20, (index) => [...(index < 10 ? [ROUTE, FORM] : []), ...times(index < 10 ? 38 : 40, (place) => `lib/${index}/${place}.ts`)]);
    const { pairs } = couplingFor(merged([...wide, ...times(20, () => [FORM]), ...times(100, (index) => [`lib/single${index}.ts`])]));
    expect(pairs).toMatchObject([{ together: 10, share: 1, byChance: 0.5 }]);
  });

  it("keeps a pair whose chance is exactly the limit, whatever the files are called", () => {
    // 21 possible pairs times C(17,5) / C(52,5) is 0.05.
    const lists = (one: string, two: string): string[][] => [
      ...times(5, () => [one, two]),
      ...times(12, (index) => [two, `lib/fresh${index}.ts`]),
      ...times(35, (index) => [`lib/known${index % 5}.ts`, `lib/new${index}.ts`]),
    ];
    const found = [
      ["a/form.ts", "m/api.ts"],
      ["z/form.ts", "m/api.ts"],
    ].map(([one = "", two = ""]) => couplingFor(merged(lists(one, two))));
    expect(found).toMatchObject(times(2, () => ({ filesCompared: 7, pairsFound: 1 })));
  });

  it("does not depend on what the files are called", () => {
    const lists = (one: string, two: string): string[][] => [
      ...times(6, () => [one, two]),
      ...times(6, (index) => [one, ...times(19, (place) => `lib/${index}/${place}.ts`)]),
      ...times(6, () => [two]),
      ...unrelated(100),
    ];
    const measured = (one: string, two: string): unknown =>
      couplingFor(merged(lists(one, two))).pairs.map(({ share, atLeast, byChance }) => [share, atLeast, byChance]);
    expect(measured("a/x.ts", "b/x.ts")).toHaveLength(1);
    expect(measured("a/x.ts", "b/x.ts")).toEqual(measured("b/x.ts", "a/x.ts"));
  });

  it("is the share of all the ways the files could have been spread over PRs of each size", () => {
    const bitsOf = (mask: number, length: number): number => times(length, (bit) => (mask >> bit) & 1).reduce((sum, bit) => sum + bit, 0);
    /** How many ways of choosing `two` of `all` changes hold each number of the first `one`. */
    const spread = ({ all, one, two }: SizeGroup): number[] => {
      const chosen = times(2 ** all, (mask) => mask).filter((mask) => bitsOf(mask, all) === two);
      return times(all + 1, (both) => chosen.filter((mask) => bitsOf(mask, one) === both).length);
    };
    const chanceByCounting = (together: number, [first, second]: [SizeGroup, SizeGroup]): number => {
      const ways = spread(first).flatMap((left, one) => spread(second).map((right, two) => ({ both: one + two, count: left * right })));
      const countFrom = (least: number): number => ways.filter(({ both }) => both >= least).reduce((sum, { count }) => sum + count, 0);
      return countFrom(together) / countFrom(0);
    };
    const random = seededRandom(4207);
    const groupOf = (all: number): SizeGroup => ({ all, one: random.below(all + 1), two: random.below(all + 1) });
    times(200, () => ({ groups: [groupOf(1 + random.below(6)), groupOf(1 + random.below(6))] as const, together: random.below(8) })).forEach(
      ({ groups, together }) => expect(togetherByLuck(together, groups)).toBeCloseTo(chanceByCounting(together, [groups[0], groups[1]]), 9),
    );
  });
});

describe("which PRs count", () => {
  it("leaves out the ones of very many files, and says how many", () => {
    const wide = (files: number): string[][] => times(8, (index) => [ROUTE, FORM, ...times(files - 2, (place) => `lib/${index}/${place}.md`)]);
    expect(couplingFor(merged([...wide(50), ...unrelated(20)]))).toMatchObject({ largePrsLeftOut: 0, pairsFound: 1 });
    expect(couplingFor(merged([...wide(51), ...unrelated(20)]))).toMatchObject({ prs: 20, largePrsLeftOut: 8, pairsFound: 0 });
  });

  it("never takes a file list GitHub cut as the whole one", () => {
    const none = { totalCount: 0, nodes: [] };
    const files = { totalCount: 130, nodes: times(100, (index) => ({ path: index === 0 ? ROUTE : `docs/${index}.md` })) };
    const read = pullRequestOf({
      ...{ number: 1, title: "fix: x", isDraft: false, createdAt: "2026-06-01T00:00:00Z", updatedAt: "2026-06-02T00:00:00Z", closedAt: null },
      ...{ mergedAt: "2026-06-02T00:00:00Z", additions: 1, deletions: 0, authorAssociation: "OWNER", author: null, mergedBy: null },
      ...{ files, labels: none, closingIssuesReferences: none, reviews: none, comments: none, timelineItems: none, commits: none },
    });
    expect(couplingFor([read])).toMatchObject({ prs: 0, largePrsLeftOut: 1 });
  });

  it("asks GitHub for more files than a PR may have here", async () => {
    const asked: string[] = [];
    const gh = async (args: string[]): Promise<string> => {
      asked.push(args.join(" "));
      return JSON.stringify({ data: { repository: { pullRequests: { totalCount: 0, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } } } });
    };
    await readPullRequests({ repo: "octo/hello", states: ["MERGED"], since: h(0), until: h(1), max: 10, gh });
    expect(Number(/files\(first:(\d+)\)/.exec(asked.join())?.[1])).toBeGreaterThan(50);
  });

  it("keeps a PR that was cut elsewhere, since its files are all there", () => {
    expect(couplingFor(merged([...together(8), ...unrelated(20)], { cut: true })).pairsFound).toBe(1);
  });

  it("does not let PRs without source files make every pair look rarer", () => {
    const code = [...together(8), ...unrelated(20)];
    const noise = times(200, (index) => [`docs/page${index}.md`, "server/test_save.py", "pkg/save_test.go", "app/save_spec.rb"]);
    expect(couplingFor(merged([...code, ...noise]))).toEqual(couplingFor(merged(code)));
  });
});

it("takes test files named the Python, Go and Ruby way as tests", () => {
  const kept = ["src/latest.ts", "src/contest_entry.py", "src/protest.go", "src/test_bed/x.go", "src/test_runner.go", "lib/plugin_spec.js", "src/load_test.ts"];
  expect(codeFiles(pr({ files: [...kept, "pkg/a_test.go", "pkg/test_a.py", "pkg/a_test.py", "app/a_test.rb", "app/a_spec.rb", "src/a.spec.ts"] }))).toEqual(
    kept,
  );
});

describe("generated repositories", () => {
  const FILES = times(120, (index) => `src/f${index}/x.ts`);
  /** Files drawn one by one, each more likely than the next by its weight, with nothing between any two. */
  const draw = (random: SeededRandom, weights: number[], size: number): string[] =>
    weights
      .map((weight, index) => ({ file: FILES[index] ?? "", key: random.fraction() ** (1 / weight) }))
      .sort((a, b) => b.key - a.key)
      .slice(0, size)
      .map(({ file }) => file);
  const SIZES: ((random: SeededRandom) => number)[] = [
    (random) => 1 + random.below(4),
    (random) => (random.fraction() < 0.1 ? 40 : 1 + random.below(3)),
    (random) => Math.ceil(1 / (random.fraction() * 0.97 + 0.03)),
  ];
  const WEIGHTS = [FILES.map(() => 1), FILES.map((_, index) => 1 / (index + 1)), FILES.map((_, index) => (index < 3 ? 60 : 1))];
  const repositories = SIZES.flatMap((size, sizeKind) =>
    WEIGHTS.flatMap((weights, weightKind) =>
      times(8, (index) => ({ size, weights, seed: 1 + index + 100 * weightKind + 1000 * sizeKind, prs: [50, 200][index % 2] ?? 50 })),
    ),
  );
  const listsOf = ({ size, weights, seed, prs }: (typeof repositories)[number]): string[][] => {
    const random = seededRandom(seed);
    return times(prs, () => draw(random, weights, size(random)));
  };

  const LUCKY = repositories.length * 0.05;

  it("list next to nothing when the files have nothing to do with each other", () => {
    const lucky = repositories.map((repository) => ({ seed: repository.seed, ...couplingFor(merged(listsOf(repository))) }));
    const seeds = lucky.filter(({ pairsFound }) => pairsFound > 0).map(({ seed }) => seed);
    expect(
      lucky.reduce((sum, { pairsFound }) => sum + pairsFound, 0),
      `seeds ${seeds.join()}`,
    ).toBeLessThanOrEqual(LUCKY);
  });

  it("still show two files that belong together, though one often changes without the other, and little else", () => {
    const [one = "", two = ""] = [FILES[60], FILES[90]];
    const isPlanted = (names: string[]): boolean => names.includes(one) && names.includes(two);
    /** In place of two others, so that only a PR of one file grows. */
    const planted = (files: string[]): string[] => [...files.filter((file) => file !== one && file !== two).slice(0, Math.max(0, files.length - 2)), one, two];
    const found = repositories.map((repository) => ({
      seed: repository.seed,
      ...couplingFor(merged(listsOf(repository).map((files, index) => (index % 5 === 0 ? planted(files) : files)))),
    }));
    const missed = found.filter((coupling) => !namesOf(coupling).some(isPlanted)).map(({ seed }) => seed);
    expect(missed.length, `seeds ${missed.join()}`).toBeLessThanOrEqual(LUCKY);
    const others = found.reduce((sum, { pairsFound }) => sum + pairsFound, 0) - (found.length - missed.length);
    expect(others).toBeLessThanOrEqual(LUCKY);
  });
});

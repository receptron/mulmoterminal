// @vitest-environment node
// Files that change together (#4207). Many pairs are tried at once, so the rules that keep a lucky one out
// matter as much as the ones that find a real one.
import { describe, expect, it } from "vitest";
import { atLeastByLuck, couplingOf, type Coupling } from "../../../server/skills/mulmoterminal-repo-report/coupling.mjs";
import { codeFiles } from "../../../server/skills/mulmoterminal-repo-report/figures.mjs";
import { pullRequestOf } from "../../../server/skills/mulmoterminal-repo-report/github.mjs";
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
const unrelated = (count: number): string[][] => times(count, (index) => [`lib/unrelated${index}.ts`]);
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
        ...{ sameFolder: false, together: 7, share: 0.88, atLeast: 0.53, byChance: 0.32, overDays: 6, examples: [7, 6, 5, 4, 3] },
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
    expect(couplingFor(merged([...together(3), ...unrelated(200)])).pairs).toEqual([]);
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
    const pair = [...together(4), ...times(3, () => [ROUTE]), ...times(3, () => [FORM])];
    const alone = couplingFor(merged([...pair, ...unrelated(48)]));
    const inACrowd = couplingFor(merged([...pair, ...times(48, (index) => [`lib/known${index % 12}.ts`])]));
    expect([alone.prs, alone.filesCompared, alone.pairsFound]).toEqual([58, 2, 1]);
    expect([inACrowd.prs, inACrowd.filesCompared, inACrowd.pairsFound]).toEqual([58, 14, 0]);
  });

  it("is the exact binomial tail", () => {
    const exact = (hits: number, tries: number, rate: number): number => {
      if (hits <= 0) return 1;
      return tries < hits ? 0 : rate * exact(hits - 1, tries - 1, rate) + (1 - rate) * exact(hits, tries - 1, rate);
    };
    const random = seededRandom(4207);
    times(300, () => ({ tries: 1 + random.below(12), rate: random.fraction() })).forEach(({ tries, rate }) => {
      const hits = 1 + random.below(tries);
      const expected = hits <= tries * rate ? 1 : exact(hits, tries, rate);
      expect(atLeastByLuck(hits, tries, rate)).toBeCloseTo(expected, 9);
    });
    expect([atLeastByLuck(2, 3, 0), atLeastByLuck(3, 3, 1)]).toEqual([0, 1]);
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
  const kept = ["src/latest.ts", "src/contest_entry.py", "src/protest.go", "src/test_bed/x.go"];
  expect(codeFiles(pr({ files: [...kept, "pkg/a_test.go", "pkg/test_a.py", "app/a_spec.rb", "src/a.spec.ts"] }))).toEqual(kept);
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

  it("list next to nothing when the files have nothing to do with each other", () => {
    const lucky = repositories
      .map((repository) => ({ seed: repository.seed, ...couplingFor(merged(listsOf(repository))) }))
      .filter((found) => found.pairsFound > 0);
    expect(lucky.length, `seeds ${lucky.map(({ seed }) => seed).join()}`).toBeLessThanOrEqual(repositories.length * 0.05);
  });

  it("still show the one pair that does belong together", () => {
    const missed = repositories.filter((repository) => {
      const lists = listsOf(repository).map((files, index) => (index % 7 === 0 ? [...files.slice(0, 10), ROUTE, FORM] : files));
      return !namesOf(couplingFor(merged(lists))).some((names) => names.includes(ROUTE) && names.includes(FORM));
    });
    expect(missed.map(({ seed }) => seed)).toEqual([]);
  });
});

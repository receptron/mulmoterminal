// Pairs of source files that keep changing in the same pull request, more than chance explains. Pure.
import { codeFiles, isFix, wilsonLow } from "./figures.mjs";

// Counts every file, not only code. It has to stay under the files github.mjs reads of a PR: a list that was
// cut there is then always left out here, and "touched only one of the two" is never said of a partial list.
const MAX_FILES = 50;
const MIN_TOGETHER = 4;
const MIN_SHARE = 0.5;
// Pairs expected in a whole report by luck alone, over every pair that could have been listed.
const LUCKY_PAIRS = 0.05;
// A chance of exactly the limit passes, whichever way its logarithms were rounded.
const ROUNDING = 1e-9;
const WIDE = 8;
const DAY_MS = 86_400_000;
const LIST_LIMIT = 15;
const EVIDENCE_LIMIT = 5;

const round2 = (value) => Math.round(value * 100) / 100;
const folderOf = (file) => file.slice(0, file.lastIndexOf("/") + 1);
const daysBetween = (times) => Math.round((Math.max(...times) - Math.min(...times)) / DAY_MS);
const newest = (prs) =>
  prs
    .toSorted((a, b) => b.mergedAt - a.mergedAt || b.number - a.number)
    .slice(0, EVIDENCE_LIMIT)
    .map((pr) => pr.number);

function logFactorials(upTo) {
  const logs = [0];
  Array.from({ length: upTo }, (_, index) => logs.push(logs[index] + Math.log(index + 1)));
  return logs;
}

/** The chances of 0, 1, 2… changes with both files, when `one` and `two` of `all` changes hold them and nothing ties them. */
function overlapChances({ all, one, two }) {
  const logs = logFactorials(all);
  const waysLog = (from, take) => logs[from] - logs[take] - logs[from - take];
  const chance = (both) => (both < one + two - all ? 0 : Math.exp(waysLog(two, both) + waysLog(all - two, one - both) - waysLog(all, one)));
  return Array.from({ length: Math.min(one, two) + 1 }, (_, both) => chance(both));
}

const convolve = (left, right) =>
  Array.from({ length: left.length + right.length - 1 }, (_, sum) => left.reduce((total, chance, index) => total + chance * (right[sum - index] ?? 0), 0));

/** The chance of `together` or more over groups of changes that each hold the files as often as they really did. */
export function togetherByLuck(together, groups) {
  const chances = groups.map(overlapChances).reduce(convolve, [1]);
  return Math.min(
    1,
    chances.slice(together).reduce((sum, chance) => sum + chance, 0),
  );
}

/** Changes are compared with others of their size, and from 8 files on of about their size: 8-15, 16-31 and so on.
 *  Hardly two of the wide ones have the same size, and alone in its group a change says nothing. */
const sizeGroupOf = ({ files }) => (files.size < WIDE ? files.size : 2 ** Math.floor(Math.log2(files.size)));
const canHoldTwo = ({ files }) => files.size > 1;

/** Every file with the changes that touched it, and how many changes there are of each size. */
function touchesOf(changes) {
  const byFile = new Map();
  const sizes = new Map();
  changes.forEach((change) => {
    sizes.set(sizeGroupOf(change), (sizes.get(sizeGroupOf(change)) ?? 0) + 1);
    change.files.forEach((file) => {
      if (!byFile.has(file)) byFile.set(file, []);
      byFile.get(file).push(change);
    });
  });
  return { changes, byFile, sizes };
}

/** How often each file was in the changes of each size. One file alone cannot be together with another, so those
 *  changes say nothing here. A file mostly in wide changes is met there by chance, which its overall frequency hides. */
function groupsOf({ byFile, sizes }, files) {
  const countIn = (file, size) => byFile.get(file).filter((change) => sizeGroupOf(change) === size).length;
  const countsIn = (size) => files.map((file) => countIn(file, size)).sort((a, b) => a - b);
  return [...sizes]
    .filter(([size]) => size > 1)
    .map(([size, all]) => {
      const [one, two] = countsIn(size);
      return { all, one, two };
    });
}

/** Counts of the pairs seen together, among the files changed often enough to be listed at all. */
function togetherOf(changes, often) {
  const counts = new Map();
  changes.forEach(({ files }) => {
    const known = [...files].filter((file) => often.has(file)).sort();
    known.forEach((one, index) =>
      known.slice(index + 1).forEach((two) => {
        const key = JSON.stringify([one, two]);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }),
    );
  });
  return [...counts].map(([key, together]) => ({ files: JSON.parse(key), together }));
}

function pairOf(touches, { files, together }) {
  const prsOf = (file) => touches.byFile.get(file).length;
  const [less, more] = prsOf(files[1]) < prsOf(files[0]) ? files.toReversed() : files;
  const groups = groupsOf(touches, files);
  return {
    ...{ less, more, together, share: together / prsOf(less), atLeast: wilsonLow(together, prsOf(less)) },
    byChance: groups.reduce((sum, { all, one, two }) => sum + (one * two) / all, 0) / prsOf(less),
    groups,
    sameFolder: folderOf(less) === folderOf(more),
  };
}

/** The pairs that stand out, those in different folders first. */
function standingOut(touches) {
  // A file mostly changed alone cannot be in a pair that often, so its pairs are not among those tried.
  const often = new Set([...touches.byFile].filter(([, changes]) => changes.filter(canHoldTwo).length >= MIN_TOGETHER).map(([file]) => file));
  const possible = (often.size * (often.size - 1)) / 2;
  const pairs = togetherOf(touches.changes, often)
    .filter(({ together }) => together >= MIN_TOGETHER)
    .map((seen) => pairOf(touches, seen))
    .filter(({ together, share, groups }) => share >= MIN_SHARE && togetherByLuck(together, groups) * possible <= LUCKY_PAIRS * (1 + ROUNDING))
    .sort((a, b) => Number(a.sameFolder) - Number(b.sameFolder) || b.atLeast - a.atLeast || b.together - a.together);
  return { filesCompared: often.size, pairs };
}

function evidenceOf({ byFile }, { less, more, together, share, atLeast, byChance, sameFolder }) {
  const side = (file, other) => {
    const alone = byFile.get(file).filter(({ files }) => !files.has(other));
    const fixes = alone.map(({ pr }) => pr).filter(isFix);
    return { file, prs: byFile.get(file).length, fixPrsWithoutOther: fixes.length, fixExamples: newest(fixes) };
  };
  const both = byFile
    .get(less)
    .filter(({ files }) => files.has(more))
    .map(({ pr }) => pr);
  return {
    ...{ files: [side(less, more), side(more, less)], sameFolder, together },
    ...{ share: round2(share), atLeast: round2(atLeast), byChance: round2(byChance) },
    ...{ overDays: daysBetween(both.map((pr) => pr.mergedAt)), examples: newest(both) },
  };
}

export function couplingOf(people, window) {
  const merged = people.filter((pr) => pr.mergedAt !== null && pr.mergedAt >= window.since);
  const small = merged.filter((pr) => pr.files.length <= MAX_FILES);
  const changes = small.map((pr) => ({ pr, files: new Set(codeFiles(pr)) })).filter(({ files }) => files.size > 0);
  const touches = touchesOf(changes);
  const { filesCompared, pairs } = standingOut(touches);
  return {
    ...{ prs: changes.length, largePrsLeftOut: merged.length - small.length, filesCompared },
    ...{ pairsFound: pairs.length, pairsInSameFolder: pairs.filter(({ sameFolder }) => sameFolder).length },
    pairs: pairs.slice(0, LIST_LIMIT).map((pair) => evidenceOf(touches, pair)),
  };
}

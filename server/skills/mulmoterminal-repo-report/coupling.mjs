// Pairs of source files that keep changing in the same pull request, more than chance explains. Pure.
import { codeFiles, isFix, wilsonLow } from "./figures.mjs";

// Counts every file, not only code. It has to stay under the files github.mjs reads of a PR: a list that was
// cut there is then always left out here, and "touched only one of the two" is never said of a partial list.
const MAX_FILES = 50;
const MIN_TOGETHER = 4;
const MIN_SHARE = 0.5;
// Pairs expected in a whole report by luck alone, over every pair that could have been listed.
const LUCKY_PAIRS = 0.05;
const DAY_MS = 86_400_000;
const LIST_LIMIT = 15;
const EVIDENCE_LIMIT = 5;

const round2 = (value) => Math.round(value * 100) / 100;
const folderOf = (file) => file.slice(0, file.lastIndexOf("/") + 1);
const daysBetween = (times) => Math.round((Math.max(...times) - Math.min(...times)) / DAY_MS);
const newest = (prs) =>
  prs
    .map((pr) => pr.number)
    .sort((a, b) => b - a)
    .slice(0, EVIDENCE_LIMIT);

/** The chance of `hits` or more out of `tries` that each succeed at `rate`. */
export function atLeastByLuck(hits, tries, rate) {
  if (hits <= tries * rate) return 1;
  if (rate <= 0) return 0;
  const waysLog = Array.from({ length: hits }, (_, index) => Math.log((tries - index) / (index + 1))).reduce((sum, value) => sum + value, 0);
  const first = Math.exp(waysLog + hits * Math.log(rate) + (tries - hits) * Math.log(1 - rate));
  const { total } = Array.from({ length: tries - hits }, (_, index) => hits + index).reduce(
    (sum, hit) => {
      const term = (sum.term * (tries - hit) * rate) / ((hit + 1) * (1 - rate));
      return { term, total: sum.total + term };
    },
    { term: first, total: first },
  );
  return Math.min(1, total);
}

/** Every file with the changes that touched it, the number of files listed over all changes, and the changes. */
function touchesOf(changes) {
  const byFile = new Map();
  changes.forEach((change) =>
    change.files.forEach((file) => {
      if (!byFile.has(file)) byFile.set(file, []);
      byFile.get(file).push(change);
    }),
  );
  return { changes, byFile, listed: changes.reduce((sum, { files }) => sum + files.size, 0) };
}

/** The share of the changes to `file` that `other` would be in if the two had nothing to do with each other.
 *  A change of many files holds any given one more easily, so this follows the sizes of the changes `file` is
 *  in; for a file that is in most changes, its plain frequency is the higher and truer of the two. */
function shareByChance({ changes, byFile, listed }, file, other) {
  const mine = byFile.get(file);
  const others = byFile.get(other).length;
  const places = mine.reduce((sum, { files }) => sum + files.size - 1, 0) / mine.length;
  return Math.min(1, Math.max(others / changes.length, (others * places) / (listed - mine.length)));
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
  const byChance = shareByChance(touches, less, more);
  const luck = atLeastByLuck(together, prsOf(less), byChance);
  return {
    less,
    more,
    together,
    byChance,
    luck,
    share: together / prsOf(less),
    atLeast: wilsonLow(together, prsOf(less)),
    sameFolder: folderOf(less) === folderOf(more),
  };
}

/** The pairs that stand out, those in different folders first. */
function standingOut(touches) {
  const often = new Set([...touches.byFile].filter(([, changes]) => changes.length >= MIN_TOGETHER).map(([file]) => file));
  const possible = (often.size * (often.size - 1)) / 2;
  const pairs = togetherOf(touches.changes, often)
    .filter(({ together }) => together >= MIN_TOGETHER)
    .map((seen) => pairOf(touches, seen))
    .filter(({ share, luck }) => share >= MIN_SHARE && luck * possible <= LUCKY_PAIRS)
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

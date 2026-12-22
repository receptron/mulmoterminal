// Which pull requests had to be repaired afterwards: a fix is listed under the one that shortly before wrote the
// lines it replaced. Pure: who wrote each line is passed in.
import { isFix } from "./figures.mjs";
import { tellingCode } from "./telling.mjs";

const DAY_MS = 86_400_000;
const RECENT_DAYS = 21;
// Below this part of the replaced lines, the fix is about something else and met a line or two on the way.
const MIN_SHARE = 0.2;
const MAX_FILES = 50;
const MAX_TRACED = 100;
const GROUP_LIMIT = 10;
const FOLLOWED_LIMIT = 15;
const FILE_LIMIT = 3;

const REVERT_TITLE = /(?:^|: ?)revert\b/i;
const DEPENDENCY_TITLE = /^\w+\((?:deps|deps-dev|dependencies)\)/i;

const round1 = (value) => Math.round(value * 10) / 10;
const round2 = (value) => Math.round(value * 100) / 100;
const share = (part, whole) => (whole === 0 ? null : round2(part / whole));

/** A new version of a dependency replaces the last one and repairs nothing, whatever its title says. */
export const isRepair = (pr) => (isFix(pr) || REVERT_TITLE.test(pr.title.trim())) && !DEPENDENCY_TITLE.test(pr.title.trim());

/** The repairs merged in the window, newest first, and how many of them are too large or too many to trace. */
export function repairsToTrace(people, window) {
  const repairs = people
    .filter((pr) => pr.mergedAt !== null && pr.mergedAt >= window.since && isRepair(pr))
    .toSorted((a, b) => b.mergedAt - a.mergedAt || b.number - a.number);
  const small = repairs.filter((pr) => pr.files.length <= MAX_FILES);
  return { traced: small.slice(0, MAX_TRACED), all: repairs.length, large: repairs.length - small.length, older: Math.max(0, small.length - MAX_TRACED) };
}

/** The lines of each hunk as they were and as they are, with their numbers in the old file. */
function hunksOf(patch) {
  const hunks = [];
  let at = 0;
  patch.split("\n").forEach((line) => {
    const hunk = /^@@ -(\d+)/.exec(line);
    if (hunk) {
      at = Number(hunk[1]);
      hunks.push({ before: [], after: [] });
      return;
    }
    const [mark, text] = [line.slice(0, 1), line.slice(1).trim()];
    if (mark === "+" || mark === " ") hunks.at(-1).after.push({ text, isChanged: mark === "+" });
    if (mark === "-" || mark === " ") hunks.at(-1).before.push({ at: at++, text, isChanged: mark === "-" });
  });
  return hunks;
}

function changedIn(lines, path) {
  const codes = tellingCode(
    lines.map(({ text }) => text),
    path,
  );
  return lines
    .map(({ at, text, isChanged }, index) => ({ at, text, isChanged, code: codes[index] }))
    .filter(({ isChanged, code }) => isChanged && code !== null);
}

/** Takes each line whose code is also in `added` out of `lines`, and its match out of `added`. */
function withoutMoved(lines, added) {
  const left = new Map();
  added.forEach((code) => left.set(code, (left.get(code) ?? 0) + 1));
  const isMoved = ({ code }) => {
    const count = left.get(code) ?? 0;
    if (count > 0) left.set(code, count - 1);
    return count > 0;
  };
  const rest = lines.filter((line) => !isMoved(line));
  return { lines: rest, added: [...left].flatMap(([code, count]) => Array.from({ length: count }, () => code)) };
}

/** The lines a change took out of files that were there before, by their old path and number. A line that is only
 *  moved, indented anew or given another comment is not one. In its own file each line needs its own match. A match left over
 *  in another file stands for every copy taken out, since nothing says which of them moved there.
 *  Null when GitHub left out a diff, since part of the lines would mislead. */
export function replacedLines(files) {
  if (files.some((file) => !file.patch && file.changes > 0)) return null;
  const changed = files
    .filter((file) => file.patch)
    .map((file) => {
      const path = file.previous_filename ?? file.filename;
      const hunks = hunksOf(file.patch);
      const removed = hunks.flatMap(({ before }) => changedIn(before, path));
      const added = hunks.flatMap(({ after }) => changedIn(after, file.filename)).map(({ code }) => code);
      return { path, ...withoutMoved(removed, added) };
    });
  const removed = changed.flatMap(({ path, lines }) => lines.map((line) => ({ path, ...line })));
  const elsewhere = new Set(changed.flatMap(({ added }) => added));
  const gone = removed.filter(({ code }) => !elsewhere.has(code));
  const byPath = Map.groupBy(gone, ({ path }) => path);
  return [...byPath].map(([path, lines]) => ({ path, lines: lines.map(({ at, text }) => ({ at, text })) }));
}

/** Whether a repair can be listed under the PR that wrote what it replaced: another one, merged shortly before. */
export function canPrecede(writer, repair) {
  const isRecent = writer.mergedAt < repair.mergedAt && repair.mergedAt - writer.mergedAt <= RECENT_DAYS * DAY_MS;
  return isRecent && writer.number !== repair.number;
}

/** Of the recent PRs, the one that wrote most of what a repair replaced, when that is enough. Older code may hold more. */
function precededBy(repair, lines) {
  const byWriter = Map.groupBy(
    lines.filter(({ writer }) => writer !== null && canPrecede(writer, repair)),
    ({ writer }) => writer.number,
  );
  const [most] = [...byWriter.values()].toSorted((a, b) => b.length - a.length || b[0].writer.mergedAt - a[0].writer.mergedAt);
  if (!most || most.length / lines.length < MIN_SHARE) return null;
  return { repair, writer: most[0].writer, lines: most.length, ofLines: lines.length, files: mostIn(most) };
}

const mostIn = (lines) =>
  [...Map.groupBy(lines, ({ path }) => path)]
    .toSorted(([, a], [, b]) => b.length - a.length)
    .slice(0, FILE_LIMIT)
    .map(([path]) => path);

const iso = (at) => new Date(at).toISOString();

const followed = ({ repair, writer, lines, ofLines, files }) => ({
  ...{ number: repair.number, title: repair.title, mergedAt: iso(repair.mergedAt) },
  ...{ after: writer.number, daysLater: round1((repair.mergedAt - writer.mergedAt) / DAY_MS), lines, ofLines, files },
});

/** Each repair has one PR before it, so following them back ends at one PR that is no repair of a recent one. */
function groupsOf(links) {
  const byRepair = new Map(links.map((link) => [link.repair.number, link]));
  const originOf = ({ writer }) => (byRepair.has(writer.number) ? originOf(byRepair.get(writer.number)) : writer);
  return [...Map.groupBy(links, (link) => originOf(link).number).values()]
    .map((group) => {
      const origin = originOf(group[0]);
      const ordered = group.toSorted((a, b) => a.repair.mergedAt - b.repair.mergedAt || a.repair.number - b.repair.number);
      return {
        ...{ number: origin.number, title: origin.title, mergedAt: iso(origin.mergedAt), isRepair: isRepair(origin) },
        ...{ repairs: group.length, overDays: round1((ordered.at(-1).repair.mergedAt - origin.mergedAt) / DAY_MS) },
        followedBy: ordered.slice(0, FOLLOWED_LIMIT).map(followed),
      };
    })
    .toSorted((a, b) => b.repairs - a.repairs || b.mergedAt.localeCompare(a.mergedAt));
}

/** `read` holds the replaced lines with their writers by PR number, or null for a PR that could not be read. */
export function repairFigures({ traced, all, large, older }, { read, problem }) {
  const withLines = traced.map((repair) => ({ repair, lines: read.get(repair.number) ?? null }));
  const replacing = withLines.filter(({ lines }) => lines !== null && lines.length > 0);
  const links = replacing.map(({ repair, lines }) => precededBy(repair, lines)).filter((link) => link !== null);
  const afterRepair = links.filter(({ writer }) => isRepair(writer)).length;
  const groups = groupsOf(links);
  return {
    ...{ repairs: all, largeLeftOut: large, olderLeftOut: older, unread: withLines.filter(({ lines }) => lines === null).length, unreadBecause: problem },
    ...{ replacingNothing: withLines.filter(({ lines }) => lines?.length === 0).length, replacingLines: replacing.length, withinDays: RECENT_DAYS },
    ...{ afterRecentPr: links.length, shareAfterRecentPr: share(links.length, replacing.length) },
    ...{ afterRecentRepair: afterRepair, shareAfterRecentRepair: share(afterRepair, replacing.length) },
    ...{ groupsFound: groups.length, groups: groups.slice(0, GROUP_LIMIT) },
  };
}

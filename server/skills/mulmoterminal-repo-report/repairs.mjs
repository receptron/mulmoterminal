// Which pull requests had to be repaired afterwards: a fix is listed under the one that shortly before wrote the
// lines it replaced. Pure: who wrote each line is passed in.
import { isFix } from "./figures.mjs";

const DAY_MS = 86_400_000;
const RECENT_DAYS = 21;
// Below this part of the replaced lines, the fix is about something else and met a line or two on the way.
const MIN_SHARE = 0.2;
const MAX_FILES = 50;
const MAX_TRACED = 100;
const MIN_WORD_CHARACTERS = 3;
const GROUP_LIMIT = 10;
const FOLLOWED_LIMIT = 15;
const FILE_LIMIT = 3;

const REVERT_TITLE = /(?:^|: ?)revert\b/i;
const DEPENDENCY_TITLE = /^\w+\((?:deps|deps-dev|dependencies)\)/i;
// They change along with the code they serve and say nothing about what was wrong.
const COMMENT_STARTS = ["//", "/*", "* ", "*/", "#", "<!--", "-- "];
const IMPORT = /^(?:import|use|using)\b|^from .* import\b|^(?:export|\}).* from ["']/;
const isCommentOrImport = (text) => text === "*" || COMMENT_STARTS.some((start) => text.startsWith(start)) || IMPORT.test(text);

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

function linesOf(patch) {
  const removed = [];
  const added = [];
  let at = 0;
  patch.split("\n").forEach((line) => {
    const hunk = /^@@ -(\d+)/.exec(line);
    if (hunk) at = Number(hunk[1]);
    else if (line.startsWith("+")) added.push(line.slice(1).trim());
    else if (line.startsWith("-")) removed.push({ at: at++, text: line.slice(1).trim() });
    else if (line.startsWith(" ")) at += 1;
  });
  return { removed, added };
}

const isTelling = ({ text }) => (text.match(/[\p{L}\p{N}]/gu) ?? []).length >= MIN_WORD_CHARACTERS && !isCommentOrImport(text);

/** The lines a change took out of files that were there before, by their old path and number. A line that is only
 *  moved or indented anew is not one. Null when GitHub left out a diff, since part of the lines would mislead. */
export function replacedLines(files) {
  if (files.some((file) => !file.patch && file.changes > 0)) return null;
  const changed = files.filter((file) => file.patch).map((file) => ({ path: file.previous_filename ?? file.filename, ...linesOf(file.patch) }));
  const kept = new Map();
  changed.flatMap(({ added }) => added).forEach((text) => kept.set(text, (kept.get(text) ?? 0) + 1));
  const isKept = ({ text }) => {
    const left = kept.get(text) ?? 0;
    if (left > 0) kept.set(text, left - 1);
    return left > 0;
  };
  return changed
    .map(({ path, removed }) => ({ path, lines: removed.filter((line) => !isKept(line)).filter(isTelling) }))
    .filter(({ lines }) => lines.length > 0);
}

/** The recent PR that wrote most of what a repair replaced, or null. */
function precededBy(repair, lines) {
  const isRecent = (writer) => writer !== null && writer.mergedAt < repair.mergedAt && repair.mergedAt - writer.mergedAt <= RECENT_DAYS * DAY_MS;
  const byWriter = Map.groupBy(
    lines.filter(({ writer }) => isRecent(writer) && writer.number !== repair.number),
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

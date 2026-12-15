// Terminal rows that read as one line, so a file path (#3920) or a URL (#4062) broken across them links
// whole. Pure: rows of cells in, link ranges (1-based inclusive columns, per row) out.
//
// Two breaks join rows. A terminal soft wrap is marked by xterm (`isWrapped`) and always joins. An
// agent's own break is not marked: Claude Code ends a row at its box edge — inside a word, after a
// `-`, before a `/` — and indents the next row. That one is read from the shape, and a seam is kept
// only when a link actually crosses it. What a link is, and which seams may hold one, is a `RowLinkRule`.
import { findFilePathLinks, PATH_RUN_AT_END, PATH_RUN_AT_START, type FilePathLinkOptions } from "../../common/filePathLinks";
import type { FileLocation } from "../../common/filePathLocation";

export interface TerminalCell {
  chars: string;
  width: number;
}

export interface TerminalRow {
  cells: TerminalCell[];
  isWrapped: boolean; // xterm's soft wrap: this row continues the one above
}

export interface RowPosition {
  row: number; // index into the rows given
  x: number; // 1-based, inclusive
}

export interface RowLink {
  text: string;
  start: RowPosition;
  end: RowPosition;
  location?: FileLocation;
}

// Claude Code's box ends one or two columns short of the terminal's right edge (measured at 60 and
// 148 columns), so a row broken there has its last character this close to the edge.
export const RIGHT_EDGE_SLACK_COLUMNS = 2;
// How far a chain is followed each way: a path over this many rows is not one anyone clicks.
export const MAX_JOINED_ROWS = 8;

interface MappedText {
  text: string;
  rows: number[];
  startCols: number[];
  endCols: number[];
}

/** A link found in one line of text: UTF-16 indexes, end exclusive. */
export interface TextLink {
  start: number;
  end: number;
  text: string;
  location?: FileLocation;
}

/** What one kind of link is, for reading rows as one line. */
export interface RowLinkRule {
  find: (line: string) => TextLink[];
  /** The run of link characters a row can end on, and one the next row can start with. */
  runAtEnd: RegExp;
  runAtStart: RegExp;
  /** Whether `tail`, the run the row ends on, can be the first part of a link that runs on. */
  tailCanContinue: (tail: string, rowText: string, aboveContinues: boolean) => boolean;
  /** Whether an agent's break (not xterm's soft wrap) between these two runs holds one link. */
  seamJoins?: (seam: Seam) => boolean;
  /** A chain of joined rows longer than this links nothing on any of its rows. */
  maxJoinedRows?: number;
  /** Read a wide glyph's breaks: the blank cell xterm leaves at a row's end when one wrapped, and an
   *  agent's box ending a column early because the next glyph needs two cells. */
  wideGlyphBreaks?: boolean;
}

/** The two runs either side of an agent's break, measured in terminal columns. */
export interface Seam {
  tail: string;
  head: string;
  tailColumns: number;
  headColumns: number;
  /** The column the next row's text starts at: 0 when it is not indented. */
  indent: number;
  /** How many columns the next row has from that indent to the right edge. */
  nextRowColumns: number;
  /** Whitespace was written after the last glyph above (any kind): a separator, where an unwritten cell is not. */
  spaceWrittenAfterTail: boolean;
}

const spanColumns = (mapped: MappedText, from: number, to: number): number =>
  to <= from ? 0 : (mapped.endCols[to - 1] ?? 0) - (mapped.startCols[from] ?? 0) + 1;

const NO_TEXT: MappedText = { text: "", rows: [], startCols: [], endCols: [] };

// Wide glyphs occupy two columns (a width-2 cell followed by a width-0 continuation cell): map every
// UTF-16 unit of cells [from, to) to the columns it starts and ends in.
function mapCells(cells: TerminalCell[], row: number, from: number, to: number): MappedText {
  const units: string[] = [];
  const startCols: number[] = [];
  const endCols: number[] = [];
  cells.slice(from, to).forEach((cell, offset) => {
    if (!cell || cell.width === 0) return; // absent, or the trailing half of a wide glyph
    const chars = cell.chars.length ? cell.chars : " "; // an unwritten cell renders as a space
    chars.split("").forEach((unit) => {
      units.push(unit);
      startCols.push(from + offset);
      endCols.push(from + offset + cell.width - 1);
    });
  });
  return { text: units.join(""), rows: units.map(() => row), startCols, endCols };
}

const concat = (parts: MappedText[]): MappedText =>
  parts.reduce(
    (all, part) => ({
      text: all.text + part.text,
      rows: [...all.rows, ...part.rows],
      startCols: [...all.startCols, ...part.startCols],
      endCols: [...all.endCols, ...part.endCols],
    }),
    NO_TEXT,
  );

const holdsText = (cell: TerminalCell | undefined): cell is TerminalCell => cell !== undefined && cell.width > 0 && cell.chars.trim() !== "";

// The first column holding text, and the last column the last text glyph covers; null on a blank row.
function firstTextColumn(cells: TerminalCell[]): number | null {
  const index = cells.findIndex(holdsText);
  return index === -1 ? null : index;
}

function lastTextColumn(cells: TerminalCell[]): number | null {
  const fromEnd = [...cells].reverse().findIndex(holdsText);
  const index = cells.length - 1 - fromEnd;
  const cell = fromEnd === -1 ? undefined : cells[index];
  return cell === undefined ? null : index + cell.width - 1;
}

// The tail needs a separator unless it is the whole text of a row that itself continues the one above —
// the middle row of a path over three — so `read the` / `docs/a.md` and a lone `foo` / `bar/baz.md` stay
// two. One that is a path already (`src/foo.ts`) is a whole path that ended the row, not half of one.
function pathTailCanContinue(tail: string, rowText: string, aboveContinues: boolean, options: FilePathLinkOptions): boolean {
  const separator = options.windowsPaths ? /[\\/]/ : /\//;
  if (!separator.test(tail) && !(aboveContinues && tail === rowText.trim())) return false;
  return !findFilePathLinks(tail, options).some((link) => link.end === tail.length);
}

/** File paths, as `findFilePathLinks` reads them. */
export const pathRowRule = (options: FilePathLinkOptions = {}): RowLinkRule => ({
  find: (line) => findFilePathLinks(line, options),
  runAtEnd: PATH_RUN_AT_END,
  runAtStart: PATH_RUN_AT_START,
  tailCanContinue: (tail, rowText, aboveContinues) => pathTailCanContinue(tail, rowText, aboveContinues, options),
});

// Whether the row had to end where it did: at the box edge, or after a `-` with no room left for the
// next piece of the word (`a-long-file-` / `name-that-…`).
function breakWasForced(columnsLeft: number, tail: string, head: MappedText): boolean {
  if (columnsLeft <= RIGHT_EDGE_SLACK_COLUMNS) return true;
  if (!tail.endsWith("-")) return false;
  const hyphen = head.text.indexOf("-");
  const pieceEnd = hyphen === -1 ? head.text.length - 1 : hyphen;
  const firstCol = head.startCols[0] ?? 0;
  return columnsLeft < (head.endCols[pieceEnd] ?? firstCol) - firstCol + 1;
}

/** The column row `below` continues row `above` from, or null when the two are separate lines.
 *  `aboveContinues`: whether `above` itself continues the row before it. */
export function continuationColumn(above: TerminalRow, below: TerminalRow, options: FilePathLinkOptions = {}, aboveContinues = false): number | null {
  return seamColumn(above, below, pathRowRule(options), aboveContinues);
}

function seamColumn(above: TerminalRow, below: TerminalRow, rule: RowLinkRule, aboveContinues: boolean): number | null {
  if (below.isWrapped) return 0;
  const lastCol = lastTextColumn(above.cells);
  const firstCol = firstTextColumn(below.cells);
  if (lastCol === null || firstCol === null) return null;
  const aboveMapped = mapCells(above.cells, 0, 0, lastCol + 1);
  const aboveText = aboveMapped.text;
  const tail = rule.runAtEnd.exec(aboveText)?.[0] ?? "";
  const rest = mapCells(below.cells, 0, firstCol, below.cells.length);
  const headLength = rule.runAtStart.exec(rest.text)?.[0].length ?? 0;
  if (headLength === 0 || !rule.tailCanContinue(tail, aboveText, aboveContinues)) return null;
  const head = { ...rest, text: rest.text.slice(0, headLength) };
  if (rule.seamJoins && !rule.seamJoins(seamAt(aboveMapped, tail, head, firstCol, below.cells.length, above.cells.slice(lastCol + 1)))) return null;
  const columnsLeft = above.cells.length - 1 - lastCol;
  const forced = breakWasForced(columnsLeft, tail, head) || (rule.wideGlyphBreaks === true && firstGlyphTooWide(head, columnsLeft));
  return forced ? firstCol : null;
}

function seamAt(above: MappedText, tail: string, head: MappedText, indent: number, rowColumns: number, afterTail: TerminalCell[]): Seam {
  return {
    tail,
    head: head.text,
    tailColumns: spanColumns(above, above.text.length - tail.length, above.text.length),
    headColumns: spanColumns(head, 0, head.text.length),
    indent,
    nextRowColumns: rowColumns - indent,
    spaceWrittenAfterTail: afterTail.some((cell) => cell.chars !== "" && cell.chars.trim() === ""),
  };
}

interface RowSpan {
  row: number;
  from: number;
  to: number; // exclusive
}

// The rows read as one line with row `at`: each with the columns it contributes. A row continued by
// an agent's break ends at its last character; a soft-wrapped one keeps its trailing blanks.
function joinedSpans(rows: TerminalRow[], at: number, rule: RowLinkRule): RowSpan[] {
  const seams = new Map<number, number | null>();
  const seam = (row: number): number | null => {
    const above = rows[row];
    const below = rows[row + 1];
    if (!seams.has(row)) seams.set(row, above && below ? seamColumn(above, below, rule, row > 0 && seam(row - 1) !== null) : null);
    return seams.get(row) ?? null;
  };
  let first = at;
  while (at - first < MAX_JOINED_ROWS && first > 0 && seam(first - 1) !== null) first -= 1;
  let last = at;
  while (last - at < MAX_JOINED_ROWS && seam(last) !== null) last += 1;
  return Array.from({ length: last - first + 1 }, (_unused, offset) => first + offset).map((row) => {
    const cells = rows[row]?.cells ?? [];
    const endsAtText = row < last && !rows[row + 1]?.isWrapped;
    const padded = rule.wideGlyphBreaks === true && row < last && widePaddingBefore(cells, rows[row + 1]);
    const toWrap = padded ? cells.length - 1 : cells.length;
    return { row, from: row === first ? 0 : (seam(row - 1) ?? 0), to: endsAtText ? (lastTextColumn(cells) ?? 0) + 1 : toWrap };
  });
}

// The box holds up to the edge slack short of the right edge, so a two-cell glyph with one box column
// left goes to the next row.
function firstGlyphTooWide(head: MappedText, columnsLeft: number): boolean {
  return spanColumns(head, 0, 1) > columnsLeft - RIGHT_EDGE_SLACK_COLUMNS;
}

// A wide glyph that does not fit in the last column wraps whole, leaving that column unwritten.
function widePaddingBefore(cells: TerminalCell[], below: TerminalRow | undefined): boolean {
  const last = cells[cells.length - 1];
  return below?.isWrapped === true && below.cells[0]?.width === 2 && last !== undefined && last.chars === "" && last.width === 1;
}

function linksIn(mapped: MappedText, rule: RowLinkRule): RowLink[] {
  return rule.find(mapped.text).map((hit) => ({
    text: hit.text,
    start: { row: mapped.rows[hit.start] ?? 0, x: (mapped.startCols[hit.start] ?? 0) + 1 },
    end: { row: mapped.rows[hit.end - 1] ?? 0, x: (mapped.endCols[hit.end - 1] ?? 0) + 1 },
    ...(hit.location ? { location: hit.location } : {}),
  }));
}

const mapSpans = (rows: TerminalRow[], spans: RowSpan[]): MappedText =>
  concat(spans.map((span) => mapCells(rows[span.row]?.cells ?? [], span.row, span.from, span.to)));

// The spans cut at every seam no link crosses — those rows were separate lines after all — and the
// piece holding row `at`.
function pieceHolding(spans: RowSpan[], links: RowLink[], at: number): RowSpan[] {
  const crossesBelow = (span: RowSpan): boolean => links.some((link) => link.start.row <= span.row && link.end.row > span.row);
  const pieces = spans.reduce<RowSpan[][]>((all, span, index) => {
    const above = spans[index - 1];
    const current = all[all.length - 1];
    if (above && current && crossesBelow(above)) current.push(span);
    else all.push([span]);
    return all;
  }, []);
  return pieces.find((piece) => piece.some((span) => span.row === at)) ?? spans;
}

/** The file path links on row `at`, reading the rows around it as one line where a path runs on. */
export function computeRowLinks(rows: TerminalRow[], at: number, options: FilePathLinkOptions = {}): RowLink[] {
  return computeRuleLinks(rows, at, pathRowRule(options));
}

/** The links `rule` finds on row `at`, reading the rows around it as one line where a link runs on. */
export function computeRuleLinks(rows: TerminalRow[], at: number, rule: RowLinkRule): RowLink[] {
  const spans = joinedSpans(rows, at, rule);
  if (rule.maxJoinedRows !== undefined && spans.length > rule.maxJoinedRows) return [];
  const links = linksIn(mapSpans(rows, spans), rule);
  const kept = pieceHolding(spans, links, at);
  const final = kept.length === spans.length ? links : linksIn(mapSpans(rows, kept), rule);
  return final.filter((link) => link.start.row <= at && link.end.row >= at);
}

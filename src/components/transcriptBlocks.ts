// A turn's rows, grouped into the FRAMES the conversation pane draws (#2112).
//
// The pane shows who said what, and a turn arrives as a flat list of rows that alternates between
// speakers several times: you asked, it answered, it ran three things, it answered again. Drawing a
// frame per ROW gives a column of boxes with one line in each; drawing one per SPEAKER RUN gives
// what a chat looks like.
//
// Pure and on its own, so the grouping is pinned by tests rather than only reachable by opening a
// pane over a real session.
import type { TranscriptRow, TranscriptRowKind } from "../../common/transcriptView";

export interface TranscriptBlock {
  kind: TranscriptRowKind;
  rows: TranscriptRow[];
  /** What RAN, for a tool block the reader has collapsed — the call rows' own text, in order.
   *
   *  Empty for every other kind, and empty for a tool block that is all results: the host marks the
   *  calls (`row.call`), and a block with none is output whose call fell outside the window. */
  calls: string[];
}

/** A row standing for tool rows the host left out. Always a block of its own: inside a collapsed tool
 *  block nobody would see it. */
const isOmission = (row: TranscriptRow): boolean => typeof row.omitted === "number";
export const isOmissionBlock = (block: TranscriptBlock): boolean => block.rows.some(isOmission);

/** Stands alone in the chat, so "Stopped" never takes the place of what was said beside it. */
export const isInterruption = (row: TranscriptRow | undefined): boolean => row?.interruption === true;
/** The interruption is a fact about the turn, not something the user said. */
export const isInterruptionBlock = (block: TranscriptBlock): boolean => block.kind !== "assistant" && block.kind !== "tool" && block.rows.some(isInterruption);

/** Consecutive rows of one kind, in order. Never merges across a gap: `user, assistant, user` is
 *  three frames, because that is three things being said. A row `standsAlone` says is a block of its own. */
export function groupTurnRows(rows: readonly TranscriptRow[], standsAlone: (row: TranscriptRow) => boolean = () => false): TranscriptBlock[] {
  const alone = (row: TranscriptRow): boolean => isOmission(row) || standsAlone(row);
  return rows.reduce<TranscriptBlock[]>((blocks, row, index) => {
    const last = blocks[blocks.length - 1];
    const previous = rows[index - 1];
    const joins = last?.kind === row.kind && !alone(row) && (previous === undefined || !alone(previous));
    const block = joins ? last : null;
    if (block === null) blocks.push({ kind: row.kind, rows: [row], calls: callsOf([row]) });
    else {
      block.rows.push(row);
      block.calls = callsOf(block.rows);
    }
    return blocks;
  }, []);
}

/** The first line of each call row — the tool's name and, for codex and cursor, the head of its
 *  arguments. One LINE, because the label sits in a collapsed header: the argument head can carry a
 *  newline, and a two-line label pushes the rest of the conversation down to say nothing new. */
const callsOf = (rows: readonly TranscriptRow[]): string[] => rows.filter((row) => row.call === true).map((row) => row.text.split("\n")[0] ?? "");

/** What a collapsed tool block says on its one line.
 *
 *  Names the tools when the host marked them, and falls back to counting rows when it did not — a
 *  block of results whose calls fell outside the window still has to say what it is, or it reads as
 *  an empty frame with a chevron. */
export function toolBlockLabel(block: TranscriptBlock): string {
  if (block.calls.length > 0) return block.calls.join(" · ");
  return block.rows.length === 1 ? "1 tool result" : `${block.rows.length} tool results`;
}

// The chat's echo of what was just sent, until the transcript has it.
//
// A prompt sent while a turn runs is NOT written to Claude's transcript as a `user` record: it
// arrives as `queue-operation` / `attachment` records (#1748, server/session/transcript/prompt-history.ts)
// and is absorbed into the running turn. The view renders the human `queued_command` attachment as a
// user row once Claude takes the message in, which can be well after the send, and agents other than
// claude write no such row at all. So "the transcript changed" is no sign the message is in it, and an
// echo dropped then vanished a moment after it was sent. An echo is retired by the row it stands for
// appearing, or by the turn ending.
import type { TranscriptTurn } from "../../common/transcriptView";
import type { AttentionStatus } from "./attentionStatus";
import { turnIdOf } from "./chatTurnKeys";

/** One sent message, shown until the transcript has it. */
export interface PendingEcho {
  text: string;
  /** Rows saying this text that are NOT its row: on screen when it was sent, on a page asked for
   *  before it was sent, or already taken by an echo ahead of it (`rowIdsSaying`). Rows rather than a
   *  count, because the host evicts whole turns from the front and an older row with the same words
   *  can leave the page at the moment the new one arrives (#4194). */
  claimed: readonly string[];
  /** The newest transcript read that had STARTED when this was sent. A page from that read or an
   *  older one was asked for before the message existed, so it only says what was already there. */
  lastReadBefore: number;
}

/** Every user row in `turns`, named and grouped by its trimmed text, in one pass. A row's name is its
 *  text, its turn's identity (`turnIdOf`), its place among that turn's user rows — fixed while the
 *  turn is on the page, since rows are only appended — and how many rows with that same text and
 *  place came before it. The text is in the name and the count is over rows with that text only, so a
 *  turn saying something else can neither collide with nor rename one that says it. Two rows are not
 *  named at all: an interruption, which is the agent's own record and never a sent message, and a
 *  clipped one, whose text is only the start of what was sent and may be all of another message. */
export function rowIdsByText(turns: readonly TranscriptTurn[]): Map<string, string[]> {
  const repeats = new Map<string, number>();
  const byText = new Map<string, string[]>();
  turns.forEach((turn) =>
    turn.rows
      .filter((row) => row.kind === "user")
      .forEach((row, index) => {
        if (row.interruption === true || row.clipped === true) return;
        const text = row.text.trim();
        const name = JSON.stringify([text, turnIdOf(turn), index]);
        const repeat = repeats.get(name) ?? 0;
        repeats.set(name, repeat + 1);
        const ids = byText.get(text) ?? [];
        ids.push(JSON.stringify([name, repeat]));
        byText.set(text, ids);
      }),
  );
  return byText;
}

/** The user rows in `turns` saying `text`, named as `rowIdsByText` names them. */
export const rowIdsSaying = (turns: readonly TranscriptTurn[], text: string): string[] => rowIdsByText(turns).get(text.trim()) ?? [];

/** Every user row a newest-page refresh has shown, by its trimmed text. A refresh can be OLDER than the
 *  one before it — overlapping reads can reach the host in the other order — so what is on screen at a
 *  send is not all the client has seen. Pages loaded by scrolling back are not recorded. */
export type ShownRows = ReadonlyMap<string, readonly string[]>;

/** `shown` once `turns` has been on screen too. */
export function withShown(shown: ShownRows, turns: readonly TranscriptTurn[]): ShownRows {
  const next = new Map(shown);
  rowIdsByText(turns).forEach((ids, text) => next.set(text, [...new Set([...(shown.get(text) ?? []), ...ids])]));
  return next;
}

/** The echoes once `text` has been sent, with `turns` on screen, `shown` every row shown before, and
 *  `lastRead` the newest read started. */
export function withSent(
  echoes: readonly PendingEcho[],
  text: string,
  turns: readonly TranscriptTurn[],
  lastRead: number,
  shown: ShownRows = new Map(),
): PendingEcho[] {
  const claimed = [...new Set([...(shown.get(text.trim()) ?? []), ...rowIdsSaying(turns, text)])];
  return [...echoes, { text, claimed, lastReadBefore: lastRead }];
}

/** One echo against a page: retired by the first row saying it that nobody has claimed, which is then
 *  claimed for every echo behind it. A page asked for before the send retires nothing; what it holds
 *  is claimed as already there. */
function reconcile(echo: PendingEcho, turns: readonly TranscriptTurn[], read: number, taken: Set<string>): PendingEcho | null {
  const saying = rowIdsSaying(turns, echo.text);
  const claimed = new Set([...echo.claimed, ...[...taken].filter((id) => saying.includes(id))]);
  if (read <= echo.lastReadBefore) return { ...echo, claimed: [...new Set([...claimed, ...saying])] };
  const own = saying.find((id) => !claimed.has(id));
  if (own === undefined) return claimed.size === echo.claimed.length ? echo : { ...echo, claimed: [...claimed] };
  taken.add(own);
  return null;
}

/** The echoes a page from read number `read` leaves standing, oldest first so each row goes to the
 *  earliest message it can be. */
export function stillPending(echoes: readonly PendingEcho[], turns: readonly TranscriptTurn[], read: number): PendingEcho[] {
  const taken = new Set<string>();
  return echoes.flatMap((echo) => {
    const left = reconcile(echo, turns, read, taken);
    return left === null ? [] : [left];
  });
}

const SETTLED: ReadonlySet<AttentionStatus> = new Set(["done", "idle"]);

/** A turn ended: the session moved from running or waiting to settled. A message absorbed into that
 *  turn has its row by then if it is ever getting one, and one held for the next turn opens it with a
 *  row of its own, so no echo outlives this. A status that only moves between settled states is not an end. */
export const turnEnded = (before: AttentionStatus, now: AttentionStatus): boolean => SETTLED.has(now) && !SETTLED.has(before);

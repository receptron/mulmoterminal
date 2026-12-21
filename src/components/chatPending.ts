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

const sameText = (a: string, b: string): boolean => a.trim() === b.trim();

/** The user rows in `turns` saying `text`, each named by its turn's identity (`turnIdOf`), its place
 *  among that turn's user rows — fixed while the turn is on the page, since rows are only appended —
 *  and, among rows saying it with that same name, how many came before. That count is taken over
 *  matching rows only, so a turn that does not say `text` can never rename one that does. The text is
 *  part of the name because two turns can share an identity, and a row taken for one text must not
 *  count as taken for another. */
export function rowIdsSaying(turns: readonly TranscriptTurn[], text: string): string[] {
  const repeats = new Map<string, number>();
  return turns.flatMap((turn) =>
    turn.rows
      .filter((row) => row.kind === "user")
      .flatMap((row, index) => {
        if (!sameText(row.text, text)) return [];
        const name = JSON.stringify([text.trim(), turnIdOf(turn), index]);
        const repeat = repeats.get(name) ?? 0;
        repeats.set(name, repeat + 1);
        return [JSON.stringify([name, repeat])];
      }),
  );
}

/** Every user row any applied page has shown, by its trimmed text. A page can be OLDER than the one
 *  before it — overlapping reads can reach the host in the other order — so what is on screen at a
 *  send is not all the client has seen. */
export type ShownRows = ReadonlyMap<string, readonly string[]>;

/** `shown` once `turns` has been on screen too. */
export function withShown(shown: ShownRows, turns: readonly TranscriptTurn[]): ShownRows {
  const texts = new Set(turns.flatMap((turn) => turn.rows.filter((row) => row.kind === "user").map((row) => row.text.trim())));
  const next = new Map(shown);
  texts.forEach((text) => next.set(text, [...new Set([...(shown.get(text) ?? []), ...rowIdsSaying(turns, text)])]));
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

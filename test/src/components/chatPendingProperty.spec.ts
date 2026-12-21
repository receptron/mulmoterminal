import { describe, it, expect } from "vitest";
import { stillPending, withSent, type PendingEcho } from "../../../src/components/chatPending";
import type { TranscriptRow, TranscriptTurn } from "../../../common/transcriptView";
import { seededRandom, type SeededRandom } from "../../helpers/seededRandom";

// Generated conversations: sends, pages that grow the newest turn or open one, pages that evict from
// the front (#4194), and pages asked for before the latest send. The property is stated against when
// each row was WRITTEN, which the code under test never sees.

const CASES = 400;
const STEPS = 14;
const SEND_CHANCE = 0.3;
const NEW_TURN_CHANCE = 0.35;
const USER_ROW_CHANCE = 0.75;
const EVICT_CHANCE = 0.35;
const STALE_CHANCE = 0.2;
const WORDS = ["ok", "go", " ok ", "yes"];
const SEED = 4194;

interface Sent {
  echo: PendingEcho;
  at: number;
}

interface Page {
  turns: TranscriptTurn[];
  read: number;
}

interface Sim {
  turns: TranscriptTurn[];
  /** The last page delivered: what a read asked for before a send can come back holding. */
  last: Page;
  sent: Sent[];
  born: Map<TranscriptRow, number>;
  clock: number;
  read: number;
  random: SeededRandom;
}

const pick = (sim: Sim): string => sim.random.pick(WORDS);

/** User rows on `turns` saying `text` that were written after `at`. */
const rowsWrittenAfter = (sim: Sim, turns: readonly TranscriptTurn[], text: string, at: number): number =>
  turns.flatMap((turn) => turn.rows).filter((row) => row.kind === "user" && row.text.trim() === text.trim() && (sim.born.get(row) ?? -1) > at).length;

function grow(sim: Sim): void {
  const row: TranscriptRow = { kind: sim.random.fraction() < USER_ROW_CHANCE ? "user" : "assistant", text: pick(sim) };
  sim.born.set(row, sim.clock++);
  const turns = sim.turns.map((turn) => ({ at: turn.at, rows: [...turn.rows] }));
  const newest = turns.at(-1);
  if (newest === undefined || sim.random.fraction() < NEW_TURN_CHANCE) turns.push({ at: `t${sim.clock}`, rows: [row] });
  else newest.rows.push(row);
  if (turns.length > 2 && sim.random.fraction() < EVICT_CHANCE) turns.shift();
  sim.turns = turns;
}

/** The sends still pending after `left`. `stillPending` keeps order and drops entries only for a
 *  later read, which hands back the SAME echo for one it keeps; an earlier read rewrites it in place. */
function survivors(sent: readonly Sent[], left: readonly PendingEcho[], read: number): Sent[] {
  const rest = [...left];
  return sent.flatMap((each) => {
    if (read <= each.echo.lastReadBefore) return rest.splice(0, 1).map((echo) => ({ echo, at: each.at }));
    const index = rest.indexOf(each.echo);
    return index === -1 ? [] : rest.splice(index, 1).map((echo) => ({ echo, at: each.at }));
  });
}

/** What is wrong after `page`, or null: an echo retired without a row written after it, one retired
 *  by a page asked for before it was sent, or one kept although its row is on a later page. */
function deliver(sim: Sim, page: Page): string | null {
  const left = stillPending(
    sim.sent.map((each) => each.echo),
    page.turns,
    page.read,
  );
  const kept = survivors(sim.sent, left, page.read);
  const retired = sim.sent.filter((each) => !kept.some((survivor) => survivor.at === each.at));
  const wrong =
    retired.find((each) => page.read <= each.echo.lastReadBefore || rowsWrittenAfter(sim, page.turns, each.echo.text, each.at) <= each.echo.ahead) ??
    kept.find((each) => page.read > each.echo.lastReadBefore && rowsWrittenAfter(sim, page.turns, each.echo.text, each.at) > each.echo.ahead);
  sim.sent = kept;
  return wrong ? JSON.stringify({ wrong, retired: retired.includes(wrong), page }) : null;
}

/** A fresh read of what is there now, or (sometimes) the last page again under its old read number. */
function readPage(sim: Sim): string | null {
  if (sim.random.fraction() < STALE_CHANCE) return deliver(sim, sim.last);
  sim.read += 1;
  grow(sim);
  sim.last = { turns: sim.turns, read: sim.read };
  return deliver(sim, sim.last);
}

function step(sim: Sim): string | null {
  if (sim.random.fraction() >= SEND_CHANCE) return readPage(sim);
  const echoes = withSent(
    sim.sent.map((each) => each.echo),
    pick(sim),
    sim.turns,
    sim.read,
  );
  const echo = echoes.at(-1);
  if (echo) sim.sent.push({ echo, at: sim.clock++ });
  return null;
}

function runCase(random: SeededRandom): string | null {
  const sim: Sim = { turns: [], last: { turns: [], read: 0 }, sent: [], born: new Map(), clock: 0, read: 0, random };
  return Array.from({ length: STEPS }, () => step(sim)).find((failure) => failure !== null) ?? null;
}

describe("chatPending, over generated conversations", () => {
  it(`retires an echo only on a row written after it, and keeps none whose row arrived (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    const failures = Array.from({ length: CASES }, () => runCase(random)).filter((failure) => failure !== null);
    expect(failures.slice(0, 1), `seed ${SEED}`).toEqual([]);
  });
});

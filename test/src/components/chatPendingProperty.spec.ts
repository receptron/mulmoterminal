import { describe, it, expect } from "vitest";
import { stillPending, withSent, withShown, type PendingEcho, type ShownRows } from "../../../src/components/chatPending";
import type { TranscriptRow, TranscriptTurn } from "../../../common/transcriptView";
import { seededRandom, type SeededRandom } from "../../helpers/seededRandom";

// Generated conversations driven the way ChatView drives chatPending: a read is numbered when it starts,
// snapshotted by the host at some later moment before it lands (so two overlapping reads can be
// snapshotted in the other order), and lands after sends or behind a newer read (which drops it); an
// unchanged page is not applied; the host evicts whole turns from the front (#4194).
//
// The oracle never reads a PendingEcho field. It knows when each message was sent and when each row
// was written, and judges by counting per text:
//   safe — the messages retired so far can each be given a distinct shown row the client could not
//          know was older: shown on no page before it was sent, nor on a page asked for before it. (A row
//          written just before the send that no page had shown yet looks no different from its own.)
//   live — at least as many as can each be given a distinct shown row written AFTER they were sent and
//          not on a page asked for before (a row written before the send that no page had shown may
//          go either way; one a pre-send page carried keeps the echo, which is the conservative side).

const CASES = 5000;
const STEPS = 30;
const WORDS = ["ok", "go", " ok "];
const SEED = 4196;
const USER_ROW_CHANCE = 0.7;
const NEW_TURN_CHANCE = 0.4;
const MOST_TURNS_EVICTED = 3;

type Act = "write" | "start" | "snap" | "land" | "send";
const ACTS: readonly Act[] = ["write", "write", "start", "snap", "land", "land", "send"];

/** An echo carrying which message it is, so the oracle can follow it through `stillPending` (which
 *  hands back the same echo or a copy of it). */
type Tagged = PendingEcho & { tag: number };
const tagOf = (echo: PendingEcho): number => ("tag" in echo && typeof echo.tag === "number" ? echo.tag : -1);

interface Message {
  text: string;
  sentAt: number;
  pending: boolean;
  /** The newest read started when it was sent. */
  readBefore: number;
  /** Rows the client has seen and knows are older than it. */
  known: Set<TranscriptRow>;
}

interface Read {
  seq: number;
  /** What the host read, once it has; null while the request is on its way there. */
  turns: TranscriptTurn[] | null;
}

interface Sim {
  random: SeededRandom;
  clock: number;
  transcript: TranscriptTurn[];
  born: Map<TranscriptRow, number>;
  shown: TranscriptTurn[];
  inFlight: Read[];
  started: number;
  applied: number;
  messages: Message[];
  echoes: PendingEcho[];
  seen: Set<TranscriptRow>;
  shownRows: ShownRows;
}

const says = (row: TranscriptRow, text: string): boolean => row.kind === "user" && row.text.trim() === text.trim();

function write(sim: Sim): void {
  const row: TranscriptRow = { kind: sim.random.fraction() < USER_ROW_CHANCE ? "user" : "assistant", text: sim.random.pick(WORDS) };
  sim.born.set(row, sim.clock++);
  const turns = sim.transcript.map((turn) => ({ at: turn.at, rows: [...turn.rows] }));
  const newest = turns.at(-1);
  if (newest === undefined || sim.random.fraction() < NEW_TURN_CHANCE) turns.push({ at: `t${sim.clock}`, rows: [row] });
  else newest.rows.push(row);
  sim.transcript = turns.slice(Math.min(sim.random.below(MOST_TURNS_EVICTED), turns.length - 1));
}

function start(sim: Sim): void {
  sim.started += 1;
  sim.inFlight.push({ seq: sim.started, turns: null });
}

/** The host reads the transcript for one outstanding request, in whatever order they reach it. */
function snap(sim: Sim): void {
  const waiting = sim.inFlight.filter((read) => read.turns === null);
  if (waiting.length > 0) sim.random.pick(waiting).turns = sim.transcript;
}

/** What ChatView does when a read lands: drop it behind a newer one, skip an unchanged page. */
function land(sim: Sim): void {
  if (sim.inFlight.length === 0) return;
  const [read] = sim.inFlight.splice(sim.random.below(sim.inFlight.length), 1);
  if (read === undefined || read.seq < sim.applied) return;
  const turns = read.turns ?? sim.transcript;
  sim.applied = read.seq;
  if (JSON.stringify(turns) === JSON.stringify(sim.shown)) return;
  sim.shown = turns;
  sim.shownRows = withShown(sim.shownRows, turns);
  const rows = turns.flatMap((turn) => turn.rows);
  rows.forEach((row) => sim.seen.add(row));
  sim.messages.filter((message) => read.seq <= message.readBefore).forEach((message) => rows.forEach((row) => message.known.add(row)));
  sim.echoes = stillPending(sim.echoes, turns, read.seq);
  const left = new Set(sim.echoes.map(tagOf));
  sim.messages.forEach((message, tag) => {
    message.pending = message.pending && left.has(tag);
  });
}

function send(sim: Sim): void {
  const text = sim.random.pick(WORDS);
  const echo = withSent(sim.echoes, text, sim.shown, sim.started, sim.shownRows).at(-1);
  if (echo === undefined) return;
  const tagged: Tagged = { ...echo, tag: sim.messages.length };
  sim.echoes = [...sim.echoes, tagged];
  const known = new Set(sim.seen);
  sim.messages.push({ text, sentAt: sim.clock++, pending: true, readBefore: sim.started, known });
}

/** How many of `messages` can each be given a distinct shown row saying `text` that `fits` it. */
function matchable(sim: Sim, messages: readonly Message[], text: string, fits: (message: Message, row: TranscriptRow) => boolean): number {
  const free = [...sim.seen].filter((row) => says(row, text));
  return [...messages]
    .sort((a, b) => b.sentAt - a.sentAt)
    .reduce((count, message) => {
      const index = free.findIndex((row) => fits(message, row));
      if (index === -1) return count;
      free.splice(index, 1);
      return count + 1;
    }, 0);
}

const writtenAfter =
  (sim: Sim) =>
  (message: Message, row: TranscriptRow): boolean =>
    (sim.born.get(row) ?? -1) > message.sentAt;
const notKnownOlder = (message: Message, row: TranscriptRow): boolean => !message.known.has(row);
/** A row the message must retire on: written after it, and not on a page asked for before it — such
 *  a page is taken to hold only what was already there, so the echo keeps to the turn's end. */
const owed =
  (sim: Sim) =>
  (message: Message, row: TranscriptRow): boolean =>
    writtenAfter(sim)(message, row) && notKnownOlder(message, row);

function verdict(sim: Sim): string | null {
  const texts = [...new Set(sim.messages.map((message) => message.text.trim()))];
  const wrong = texts.find((text) => {
    const mine = sim.messages.filter((message) => message.text.trim() === text);
    const retired = mine.filter((message) => !message.pending);
    return matchable(sim, retired, text, notKnownOlder) < retired.length || matchable(sim, mine, text, owed(sim)) > retired.length;
  });
  return wrong === undefined ? null : JSON.stringify({ text: wrong, messages: sim.messages, shown: sim.shown });
}

const ACT_RUNNERS: Record<Act, (sim: Sim) => void> = { write, start, snap, land, send };

function runCase(random: SeededRandom): string | null {
  const sim: Sim = {
    random,
    clock: 0,
    transcript: [],
    born: new Map(),
    shown: [],
    inFlight: [],
    started: 0,
    applied: 0,
    messages: [],
    echoes: [],
    seen: new Set(),
    shownRows: new Map(),
  };
  return (
    Array.from({ length: STEPS }, () => {
      ACT_RUNNERS[random.pick(ACTS)](sim);
      return verdict(sim);
    }).find((failure) => failure !== null) ?? null
  );
}

describe("chatPending, over generated conversations", () => {
  it(`retires no more messages than older-looking rows allow, and no fewer than rows written after them that no pre-send page carried (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    const failures = Array.from({ length: CASES }, () => runCase(random)).filter((failure) => failure !== null);
    expect(failures.slice(0, 1), `seed ${SEED}`).toEqual([]);
  });
});

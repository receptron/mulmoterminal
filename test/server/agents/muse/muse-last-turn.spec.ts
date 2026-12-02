// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
import { isRecord } from "../../../../common/isRecord.js";
import { museAnswerText, museLastTurnFromRecords } from "../../../../server/agents/muse/muse-last-turn.js";
import { EMPTY_TURN } from "../../../../server/session/transcript/last-turn.js";

// A live muse 1.4.25 session, every field but the deciding ones dropped and paths rewritten: a
// preamble turn, a step-by-step turn with commentaries and a shell command, then a turn cancelled
// while the model was thinking.
const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../fixtures/muse/session-1.4.25.jsonl");
const parsed: unknown[] = readFileSync(FIXTURE, "utf8")
  .split("\n")
  .filter((line) => line.trim() !== "")
  .map((line): unknown => JSON.parse(line));
const REAL = parsed.filter(isRecord);

const PREAMBLE_PROMPT =
  "First say in one sentence what you are going to do. Then read a.txt and b.txt with your tools. Then answer: what fruits are in them? End with the word FINISHED.";
const STEP_PROMPT =
  "Step by step: read a.txt and comment on it in one sentence, then run the shell command 'ls' and comment on it, then read b.txt. Finally write a 3-line Japanese summary of everything.";
const STEP_ANSWER =
  "[a.txt](/work/probe-muse/a.txt)の中身はりんごだった。\n一覧表示(`ls`)では文書が二つ見つかった。\n[b.txt](/work/probe-muse/b.txt)の中身はバナナだった。";

const runIdOf = (record: Record<string, unknown>): string =>
  isRecord(record.payload) && typeof record.payload.run_id === "string" ? record.payload.run_id : "";
const runIds = [...new Set(REAL.map(runIdOf).filter((id) => id !== ""))];
const upToRun = (index: number): Record<string, unknown>[] => REAL.filter((record) => runIds.indexOf(runIdOf(record)) <= index);

describe("museLastTurnFromRecords, against a real session", () => {
  it("falls back past the cancelled newest turn to the step-by-step one, quoting its final answer", () => {
    expect(museLastTurnFromRecords(REAL)).toEqual({ prompt: STEP_PROMPT, reply: STEP_ANSWER });
  });

  it("quotes the answer after the tools, not the preamble before them", () => {
    expect(museLastTurnFromRecords(upToRun(0))).toEqual({
      prompt: PREAMBLE_PROMPT,
      reply: "[a.txt](/work/probe-muse/a.txt) contains apple and [b.txt](/work/probe-muse/b.txt) contains banana FINISHED",
    });
  });

  it("does not quote a turn that has not ended: the step-by-step turn cut before its terminal falls back", () => {
    const terminalAt = REAL.findIndex(
      (record) => runIdOf(record) === runIds[1] && isRecord(record.payload) && isRecord(record.payload.event) && record.payload.event.kind === "terminal",
    );
    expect(terminalAt).toBeGreaterThan(0);
    expect(museLastTurnFromRecords(REAL.slice(0, terminalAt))).toEqual(museLastTurnFromRecords(upToRun(0)));
  });
});

const ID = "run-a";
const run = (event: Record<string, unknown>, runId = ID) => ({ payload_type: "runtime.session", payload: { kind: "run", run_id: runId, event } });
const started = (prompt: string, runId = ID) => run({ kind: "started", prompt }, runId);
const message = (text: string, extra: Record<string, unknown> = {}, runId = ID) => run({ kind: "assistant_message_committed", text, ...extra }, runId);
const toolCalls = (toolCallsValue: unknown, runId = ID) => run({ kind: "assistant_tool_calls_committed", tool_calls: toolCallsValue }, runId);
const terminal = (outcome: string, runId = ID) => run({ kind: "terminal", terminal: outcome }, runId);

describe("museLastTurnFromRecords, by hand", () => {
  it("answers EMPTY_TURN for no records, and for records that are not a turn's", () => {
    expect(museLastTurnFromRecords([])).toEqual(EMPTY_TURN);
    expect(museLastTurnFromRecords([{ payload_type: "session.started" }, { payload_type: "runtime.session", payload: { kind: "security_mode" } }])).toEqual(
      EMPTY_TURN,
    );
  });

  it("reads a plain completed turn", () => {
    expect(museLastTurnFromRecords([started("q"), message("a"), terminal("completed")])).toEqual({ prompt: "q", reply: "a" });
  });

  it("does not quote a cancelled turn, even one that had answered", () => {
    const records = [
      started("q1", "r1"),
      message("a1", {}, "r1"),
      terminal("completed", "r1"),
      started("q2", "r2"),
      message("a2", {}, "r2"),
      terminal("cancelled", "r2"),
    ];
    expect(museLastTurnFromRecords(records)).toEqual({ prompt: "q1", reply: "a1" });
  });

  it("a message that tool calls followed is a preamble, labelled or not", () => {
    expect(museLastTurnFromRecords([started("q"), message("pre"), toolCalls([{ name: "bash" }]), terminal("completed")])).toEqual(EMPTY_TURN);
  });

  it("a missing or empty tool list does not make a message a preamble; any other value does", () => {
    expect(museLastTurnFromRecords([started("q"), message("a"), toolCalls([]), terminal("completed")])).toEqual({ prompt: "q", reply: "a" });
    expect(museLastTurnFromRecords([started("q"), message("a"), toolCalls(undefined), terminal("completed")])).toEqual({ prompt: "q", reply: "a" });
    expect(museLastTurnFromRecords([started("q"), message("a"), toolCalls("weird"), terminal("completed")])).toEqual(EMPTY_TURN);
    expect(museLastTurnFromRecords([started("q"), message("a"), toolCalls(null), terminal("completed")])).toEqual(EMPTY_TURN);
  });

  it("a commentary message is never the answer, even with no tool call after it", () => {
    expect(museLastTurnFromRecords([started("q"), message("note", { phase: "commentary" }), terminal("completed")])).toEqual(EMPTY_TURN);
  });

  it("keeps turns apart by run id, however their events interleave", () => {
    const records = [
      started("q1", "r1"),
      started("q2", "r2"),
      message("a2", {}, "r2"),
      message("a1", {}, "r1"),
      terminal("completed", "r2"),
      terminal("completed", "r1"),
    ];
    expect(museLastTurnFromRecords(records)).toEqual({ prompt: "q2", reply: "a2" });
  });

  it("ignores task events that share a run id and an event kind", () => {
    const task = { payload_type: "runtime.session", payload: { kind: "task", run_id: ID, event: { kind: "started", prompt: "not the user" } } };
    expect(museLastTurnFromRecords([started("q"), message("a"), task, terminal("completed")])).toEqual({ prompt: "q", reply: "a" });
  });

  it("keeps the answer with no prompt when the turn began before the window", () => {
    expect(museLastTurnFromRecords([message("a"), terminal("completed")])).toEqual({ prompt: null, reply: "a" });
  });

  it("skips malformed records rather than throwing", () => {
    const records = [
      { payload_type: "runtime.session", payload: "x" },
      { payload_type: "runtime.session", payload: { kind: "run", run_id: 7, event: { kind: "started", prompt: "q" } } },
      { payload_type: "runtime.session", payload: { kind: "run", run_id: ID, event: null } },
      started("q"),
      message("a"),
      terminal("completed"),
    ];
    expect(museLastTurnFromRecords(records)).toEqual({ prompt: "q", reply: "a" });
  });
});

describe("museAnswerText", () => {
  it.each<[string, Record<string, unknown>, string | null]>([
    ["no phase", { kind: "assistant_message_committed", text: " a " }, "a"],
    ["final_answer", { kind: "assistant_message_committed", text: "a", phase: "final_answer" }, "a"],
    ["commentary", { kind: "assistant_message_committed", text: "a", phase: "commentary" }, null],
    ["an unknown phase", { kind: "assistant_message_committed", text: "a", phase: "draft" }, null],
    ["blank text", { kind: "assistant_message_committed", text: "  " }, null],
    ["a non-string text", { kind: "assistant_message_committed", text: ["a"] }, null],
    ["another kind", { kind: "reasoning_committed", text: "a" }, null],
  ])("%s", (_name, event, expected) => {
    expect(museAnswerText(event)).toBe(expected);
  });
});

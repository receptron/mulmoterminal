// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
import { isRecord } from "../../../../common/isRecord.js";
import { createMuseFold, museRecordedAt, museTurnPrompt, renderMuseEvent } from "../../../../server/session/transcript/transcript-view-muse.js";
import { emptyTranscriptScan, type TranscriptScan } from "../../../../server/session/transcript/transcript-view.js";

// A live muse 1.4.25 session, cut to the fields the readers use, tool output blanked and paths
// rewritten: a preamble turn, a step-by-step turn with a shell command, then a cancelled turn.
const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../fixtures/muse/session-1.4.25.jsonl");
const parsed: unknown[] = readFileSync(FIXTURE, "utf8")
  .split("\n")
  .filter((line) => line.trim() !== "")
  .map((line): unknown => JSON.parse(line));
const REAL = parsed.filter(isRecord);

const fold = (records: readonly Record<string, unknown>[]): TranscriptScan => {
  const scan = emptyTranscriptScan();
  const step = createMuseFold(scan);
  records.forEach(step);
  return scan;
};

const OUTPUT = { kind: "tool", text: "(tool output)" };
const call = (args: string, name = "read_file") => ({ kind: "tool", text: `${name} ${args}`, call: true });

describe("createMuseFold, against a real session", () => {
  const scan = fold(REAL);

  it("opens one turn per prompt, stamped with when it started, and none for the bookkeeping before the first", () => {
    expect(scan.truncated).toBe(false);
    expect(scan.turns.map((turn) => [turn.at, turn.rows[0]?.text])).toEqual([
      [
        "2026-12-02T20:18:13.412Z",
        "First say in one sentence what you are going to do. Then read a.txt and b.txt with your tools. Then answer: what fruits are in them? End with the word FINISHED.",
      ],
      [
        "2026-12-02T20:18:35.736Z",
        "Step by step: read a.txt and comment on it in one sentence, then run the shell command 'ls' and comment on it, then read b.txt. Finally write a 3-line Japanese summary of everything.",
      ],
      ["2026-12-02T20:19:42.979Z", "Write a 2000-word essay about fruit, reading a.txt and b.txt first."],
    ]);
  });

  it("lays a preamble turn out as the preamble, both calls, both results, then the answer", () => {
    expect(scan.turns[0]?.rows.slice(1)).toEqual([
      { kind: "assistant", text: "I will read a.txt and b.txt to list the fruits they contain." },
      call('{"path":"a.txt"}'),
      call('{"path":"b.txt"}'),
      OUTPUT,
      OUTPUT,
      { kind: "assistant", text: "[a.txt](/work/probe-muse/a.txt) contains apple and [b.txt](/work/probe-muse/b.txt) contains banana FINISHED" },
    ]);
  });

  it("keeps a step-by-step turn in the order it ran, the shell command included", () => {
    expect(scan.turns[1]?.rows.slice(1).map((row) => row.text)).toEqual([
      'read_file {"path":"a.txt"}',
      "(tool output)",
      "[a.txt](/work/probe-muse/a.txt) contains apple.",
      'bash {"command":"ls","description":"List workspace files"}',
      "(tool output)",
      "The listing shows [a.txt](/work/probe-muse/a.txt) and [b.txt](/work/probe-muse/b.txt).",
      'read_file {"path":"b.txt"}',
      "(tool output)",
      "[a.txt](/work/probe-muse/a.txt)の中身はりんごだった。\n一覧表示(`ls`)では文書が二つ見つかった。\n[b.txt](/work/probe-muse/b.txt)の中身はバナナだった。",
    ]);
  });

  it("shows a cancelled turn as far as it got", () => {
    expect(scan.turns[2]?.rows.slice(1)).toEqual([call('{"path":"a.txt"}'), call('{"path":"b.txt"}'), OUTPUT, OUTPUT]);
  });
});

const run = (event: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  payload_type: "runtime.session",
  payload: { kind: "run", run_id: "r1", event },
  ...extra,
});

describe("createMuseFold, by hand", () => {
  it("drops a fragment before the first prompt, and marks the view truncated only when it showed something", () => {
    expect(fold([run({ kind: "assistant_message_committed", text: "tail of an older turn" })]).truncated).toBe(true);
    expect(fold([run({ kind: "model_completed" })]).truncated).toBe(false);
  });

  it("ignores task records, though they share the run id and the event kind", () => {
    const task = { payload_type: "runtime.session", payload: { kind: "task", run_id: "r1", event: { kind: "started", prompt: "not the user" } } };
    expect(fold([task, run({ kind: "started", prompt: "q" })]).turns.map((turn) => turn.rows)).toEqual([[{ kind: "user", text: "q" }]]);
  });

  it("gives a turn no time when the record carries none it can read", () => {
    expect(fold([run({ kind: "started", prompt: "q" }, { recorded_at: "yesterday" })]).turns[0]?.at).toBeNull();
  });
});

describe("renderMuseEvent", () => {
  it.each<[string, Record<string, unknown>, unknown[]]>([
    ["a message", { kind: "assistant_message_committed", text: " hi " }, [{ kind: "assistant", text: "hi" }]],
    ["a blank message", { kind: "assistant_message_committed", text: "  " }, []],
    ["calls", { kind: "assistant_tool_calls_committed", tool_calls: [{ name: "bash", args: '{"command":"ls"}' }] }, [call('{"command":"ls"}', "bash")]],
    ["calls that are not a list", { kind: "assistant_tool_calls_committed", tool_calls: "x" }, [{ kind: "unknown", text: expect.any(String) }]],
    ["no calls listed", { kind: "assistant_tool_calls_committed" }, []],
    ["no results listed", { kind: "tool_result_batch_committed" }, []],
    ["a call that is not an object", { kind: "assistant_tool_calls_committed", tool_calls: [7] }, [{ kind: "unknown", text: expect.any(String) }]],
    ["results", { kind: "tool_result_batch_committed", results: [{ text: "out" }, { text: " " }] }, [{ kind: "tool", text: "out" }]],
    ["results that are not a list", { kind: "tool_result_batch_committed", results: null }, [{ kind: "unknown", text: expect.any(String) }]],
    ["muse's bookkeeping", { kind: "model_request_configured", base_instructions: "…" }, []],
    ["the end of a turn", { kind: "terminal", terminal: "cancelled" }, []],
  ])("%s", (_name, event, rows) => {
    expect(renderMuseEvent(event)).toEqual(rows);
  });
});

describe("museTurnPrompt", () => {
  it("is the prompt of a started event only, and null when it is blank", () => {
    expect(museTurnPrompt({ kind: "started", prompt: " q " })).toBe("q");
    expect(museTurnPrompt({ kind: "started", prompt: " " })).toBeNull();
    expect(museTurnPrompt({ kind: "started" })).toBeNull();
    expect(museTurnPrompt({ kind: "assistant_message_committed", text: "q" })).toBeNull();
  });
});

describe("museRecordedAt", () => {
  it("reads microseconds since the epoch, and nothing else", () => {
    expect(museRecordedAt(1796242693412963)).toBe("2026-12-02T20:18:13.412Z");
    expect(museRecordedAt("1796242693412963")).toBeNull();
    expect(museRecordedAt(Number.NaN)).toBeNull();
    expect(museRecordedAt(Number.MAX_VALUE)).toBeNull();
  });
});

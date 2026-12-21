// @vitest-environment node
//
// Claude Code's interruption record belongs to the turn it stopped (#4198). Every reader that asks
// the turn boundary — the latest prompt, the prompt list, the turns a title is summarised from, the
// tools the open turn ran, the summary scan — must neither take it for a prompt nor start a turn at
// it. The same words TYPED are a prompt, and stay one (#4195).
import { describe, it, expect } from "vitest";
import { transcriptPrompts } from "../../../../server/session/transcript/prompt-history";
import { createSummaryScan } from "../../../../server/session/transcript/summary-scan";
import {
  conversationTurnsFromParsed,
  createCurrentTurnToolScan,
  latestUserPromptFromParsed,
  turnOpeningPrompt,
} from "../../../../server/session/transcript/transcript";
import { emptyTurnBoundary, windowTurnBoundary } from "../../../../server/session/transcript/turn-boundary";

const MARKER = "[Request interrupted by user]";
const FOR_TOOL = "[Request interrupted by user for tool use]";
const RESPONSE_MAX = 400;

const typed = (text: string, promptId: string, second: number) => ({
  type: "user",
  promptSource: "typed",
  promptId,
  timestamp: `2026-01-01T00:00:0${second}.000Z`,
  message: { role: "user", content: text },
});
const working = {
  type: "assistant",
  timestamp: "2026-01-01T00:00:01.000Z",
  message: {
    role: "assistant",
    content: [
      { type: "text", text: "working on it" },
      { type: "tool_use", id: "t1", name: "Bash", input: {} },
    ],
  },
};
const interruption = (text: string) => ({
  type: "user",
  promptId: "p1",
  timestamp: "2026-01-01T00:00:02.000Z",
  message: { role: "user", content: [{ type: "text", text }] },
});

const summaryOf = (records: Record<string, unknown>[]) => {
  const scan = createSummaryScan();
  records.forEach((record) => scan.add(record));
  return scan.finish(RESPONSE_MAX);
};
const toolsOf = (records: Record<string, unknown>[]) => {
  const scan = createCurrentTurnToolScan();
  records.forEach((record) => scan.add(record));
  return scan.names();
};

describe.each([MARKER, FOR_TOOL])("an interruption record saying %s", (text) => {
  const stopped = [typed("go", "p1", 0), working, interruption(text)];

  it("leaves the prompt it stopped as the latest one", () => {
    expect(latestUserPromptFromParsed(stopped)).toBe("go");
    expect(summaryOf(stopped).lastPrompt).toBe("go");
  });

  it("is not listed as a prompt", () => {
    expect(transcriptPrompts(stopped).map((entry) => entry.text)).toEqual(["go"]);
  });

  it("adds no turn to summarise or count", () => {
    expect(conversationTurnsFromParsed(stopped).map((turn) => turn.role)).toEqual(["user", "assistant"]);
    expect(summaryOf(stopped).userTurns).toBe(1);
  });

  it("keeps the tools the stopped turn ran", () => {
    expect(toolsOf(stopped)).toEqual(["Bash"]);
    expect(summaryOf(stopped).toolNames).toEqual(["Bash"]);
  });

  it("does not hold back the next prompt, which opens a turn as usual", () => {
    const next = [...stopped, typed("try again", "p2", 3)];
    expect(latestUserPromptFromParsed(next)).toBe("try again");
    expect(transcriptPrompts(next).map((entry) => entry.text)).toEqual(["go", "try again"]);
    expect(toolsOf(next)).toEqual([]);
  });
});

describe("the same words typed (#4195)", () => {
  it("are a prompt like any other", () => {
    const records = [typed("go", "p1", 0), working, typed(MARKER, "p2", 2)];
    expect(latestUserPromptFromParsed(records)).toBe(MARKER);
    expect(transcriptPrompts(records).map((entry) => entry.text)).toEqual(["go", MARKER]);
    expect(summaryOf(records).userTurns).toBe(2);
    expect(toolsOf(records)).toEqual([]);
  });
});

describe("the turn boundary across an interruption", () => {
  // An unsubmitted meta record continues a turn only under the open turn's id, so what the boundary
  // remembers after the interruption is observable through the meta record that follows it.
  const meta = (promptId: string) => ({ type: "user", isMeta: true, promptId, message: { role: "user", content: "skill body" } });
  const otherId = { ...interruption(MARKER), promptId: "p9" };

  it("keeps the open turn's id, even when the record carries another", () => {
    const state = emptyTurnBoundary();
    turnOpeningPrompt(state, typed("go", "p1", 0));
    expect(turnOpeningPrompt(state, otherId)).toBeNull();
    expect(state).toEqual({ openPromptId: "p1", known: true });
    expect(turnOpeningPrompt(state, meta("p1"))).toBeNull();
    expect(turnOpeningPrompt(state, meta("p9"))).toBe("skill body");
  });

  it("leaves a window that began mid-turn still unknown", () => {
    const state = windowTurnBoundary();
    expect(turnOpeningPrompt(state, otherId)).toBeNull();
    expect(state).toEqual({ openPromptId: null, known: false });
  });
});

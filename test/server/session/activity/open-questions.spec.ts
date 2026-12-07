// @vitest-environment node
import { describe, expect, it } from "vitest";
import { nextOpenQuestions } from "../../../../server/session/activity/open-questions.js";

const ASK = "AskUserQuestion";
const none: ReadonlySet<string> = new Set();
const open = (...ids: string[]): ReadonlySet<string> => new Set(ids);

describe("nextOpenQuestions", () => {
  it("opens on the question's own PreToolUse and closes on its PostToolUse or failure", () => {
    expect([...nextOpenQuestions(none, "PreToolUse", ASK, "q1")]).toEqual(["q1"]);
    expect([...nextOpenQuestions(open("q1"), "PostToolUse", ASK, "q1")]).toEqual([]);
    expect([...nextOpenQuestions(open("q1"), "PostToolUseFailure", ASK, "q1")]).toEqual([]);
  });

  it("stays open through another agent's hooks while the question waits", () => {
    const sequence: [string, string | undefined, string | undefined][] = [
      ["PreToolUse", "Agent", "a1"],
      ["PostToolUse", "Agent", "a1"],
      ["PreToolUse", "Bash", "b1"],
      ["Notification", undefined, undefined],
      ["SubagentStop", undefined, undefined],
    ];
    const after = sequence.reduce((set, [event, tool, id]) => nextOpenQuestions(set, event, tool, id), open("q1"));
    expect([...after]).toEqual(["q1"]);
  });

  it("forgets every open question when the turn ends, a new one starts, or the conversation changes", () => {
    for (const event of ["Stop", "StopFailure", "UserPromptSubmit", "SessionStart"]) {
      expect([...nextOpenQuestions(open("q1", "q2"), event, undefined, undefined)]).toEqual([]);
    }
  });

  it("returns the same set when nothing changed, so a caller can tell by identity", () => {
    const set = open("q1");
    expect(nextOpenQuestions(set, "PreToolUse", "Bash", "b1")).toBe(set);
    expect(nextOpenQuestions(set, "PreToolUse", ASK, "q1")).toBe(set);
    expect(nextOpenQuestions(set, "PostToolUse", "Bash", "zz")).toBe(set);
    expect(nextOpenQuestions(none, "Stop", undefined, undefined)).toBe(none);
  });

  it("ignores a question with no tool_use_id, and other tools' calls", () => {
    expect(nextOpenQuestions(none, "PreToolUse", ASK, undefined)).toBe(none);
    expect(nextOpenQuestions(none, "PreToolUse", "Bash", "b1")).toBe(none);
    expect(nextOpenQuestions(none, "", undefined, "x")).toBe(none);
  });
});

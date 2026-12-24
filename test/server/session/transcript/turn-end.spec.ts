// @vitest-environment node
// Whether the last turn of a Claude transcript is over (#4230). The records are shaped as Claude Code writes them.
import { describe, expect, it } from "vitest";
import { lastTurnEnd } from "../../../../server/session/transcript/turn-end";

const at = (second: number) => `2026-01-01T00:00:${String(second).padStart(2, "0")}.000Z`;
const user = (second: number, content: unknown = "go", rest: object = {}) => ({
  type: "user",
  message: { role: "user", content },
  timestamp: at(second),
  ...rest,
});
const reply = (second: number, rest: object = {}) => ({ type: "assistant", message: { role: "assistant", content: [] }, timestamp: at(second), ...rest });
const system = (subtype: string, second: number, rest: object = {}) => ({ type: "system", subtype, timestamp: at(second), ...rest });
const ended = (second: number, backgroundAgents = 0) => ({ atMs: Date.parse(at(second)), backgroundAgents });

describe("lastTurnEnd", () => {
  it.each([
    ["the Stop hooks have run", [user(1), reply(2), system("stop_hook_summary", 3)], ended(3)],
    ["its duration was written", [user(1), reply(2), system("stop_hook_summary", 3), system("turn_duration", 4)], ended(4)],
    ["agents were left running", [reply(2), system("turn_duration", 4, { pendingBackgroundAgentCount: 2 })], ended(4, 2)],
    ["the user interrupted it", [user(1), user(5, [{ type: "text", text: "[Request interrupted by user]" }])], ended(5)],
    ["a record that is no part of a turn follows", [system("turn_duration", 4), { type: "file-history-snapshot" }, system("local_command", 6)], ended(4)],
    ["another agent's record follows", [system("turn_duration", 4), reply(6, { isSidechain: true })], ended(4)],
  ])("is the end when %s", (_name, records, end) => {
    expect(lastTurnEnd(records)).toEqual(end);
  });

  it.each([
    ["a prompt came after it", [system("turn_duration", 4), user(5)]],
    ["the agent is replying", [user(1), reply(2)]],
    ["only another agent's turn ended", [user(1), system("turn_duration", 4, { isSidechain: true })]],
    ["the end has no time", [{ type: "system", subtype: "turn_duration" }]],
    ["there is nothing", []],
  ])("is not known when %s", (_name, records) => {
    expect(lastTurnEnd(records)).toBeNull();
  });
});

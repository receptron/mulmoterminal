// @vitest-environment node
import { describe, it, expect } from "vitest";
import { headHasConversation } from "../../../../server/session/transcript/fork-conversation.js";

// What an empty fork held in #3860: two metadata lines and nothing a reader could show.
const EMPTY_FORK = ['{"type":"ai-title","aiTitle":"fix the release"}', '{"type":"agent-name","agentName":"main"}', ""].join("\n");
const USER = '{"parentUuid":null,"type":"user","message":{"role":"user","content":"hi"}}';
const ASSISTANT = '{"parentUuid":"a","type":"assistant","message":{"role":"assistant","content":[]}}';

describe("headHasConversation", () => {
  it("is false for a fork that has only its metadata", () => {
    expect(headHasConversation(EMPTY_FORK, false)).toBe(false);
  });

  it.each([
    ["a user line", USER],
    ["an assistant line", ASSISTANT],
  ])("is true once the history holds %s", (_label, line) => {
    expect(headHasConversation(`${EMPTY_FORK}${line}\n`, false)).toBe(true);
  });

  // The last line of a file being written may lack its newline; it is still a whole record.
  it("reads a final line with no newline", () => {
    expect(headHasConversation(`${EMPTY_FORK}${USER}`, false)).toBe(true);
  });

  it("is true for a head that filled the window, whatever it shows", () => {
    expect(headHasConversation("", true)).toBe(true);
    expect(headHasConversation(EMPTY_FORK, true)).toBe(true);
  });

  it.each([
    ["an empty file", ""],
    ["blank lines", "\n\n\n"],
    ["a cut-off user line", USER.slice(0, 30)],
    ["malformed json", "{type:user}\n"],
    ["a json array", '["user"]\n'],
    ["a json string", '"user"\n'],
    ["null", "null\n"],
    ["a non-string type", '{"type":1}\n'],
    ["a nested user type only", '{"type":"summary","message":{"type":"user"}}\n'],
    ["a type in the wrong case", '{"type":"User"}\n'],
    ["other record types", '{"type":"summary"}\n{"type":"continued-in"}\n{"type":"system"}\n'],
  ])("is false for %s", (_label, head) => {
    expect(headHasConversation(head, false)).toBe(false);
  });
});

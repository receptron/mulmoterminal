// @vitest-environment node
// When the chat view's sender may empty a session's input box (#3610). The key that empties it is the
// key that interrupts a running turn, so what is pinned is every way it must NOT be sent.
import { describe, it, expect } from "vitest";
import { createChatClearGate } from "../../../server/session/chat-clear-gate.js";

const SESSION = "s1";

function setup() {
  const host = { idle: true, lastPrompt: "the previous prompt" as string | undefined };
  const gate = createChatClearGate({ idle: () => host.idle, lastPrompt: () => host.lastPrompt });
  return { host, gate };
}

describe("createChatClearGate", () => {
  it("clears for an idle session, and never for one that is not", () => {
    const { host, gate } = setup();
    expect(gate.mayClear(SESSION)).toBe(true);
    host.idle = false;
    expect(gate.mayClear(SESSION)).toBe(false);
  });

  it("does not clear a second time before the first send's prompt has been reported", () => {
    const { gate } = setup();
    gate.sent(SESSION);
    // The host still reads idle: nothing has reported the new turn. A Ctrl-C now would land in it.
    expect(gate.mayClear(SESSION)).toBe(false);
  });

  it("clears again once that prompt was reported and its turn has ended", () => {
    const { host, gate } = setup();
    gate.sent(SESSION);
    host.lastPrompt = "the message that was sent"; // the prompt hook arrived
    host.idle = false; // its turn is running
    expect(gate.mayClear(SESSION)).toBe(false);
    host.idle = true; // and has ended
    expect(gate.mayClear(SESSION)).toBe(true);
  });

  it("keeps each session's sends apart", () => {
    const { gate } = setup();
    gate.sent(SESSION);
    expect(gate.mayClear("another")).toBe(true);
  });
});

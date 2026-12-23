// @vitest-environment node
// When the chat view's sender may empty a session's input box (#3610). The key that empties it is the
// key that interrupts a running turn, so what is pinned is every way it must NOT be sent.
import type { WriteOutcome } from "../../../server/infra/process/write-outcome";
import { describe, it, expect, vi } from "vitest";
import { createChatClearGate, notingPastes } from "../../../server/session/chat-clear-gate.js";
import { createTerminalInputSender, CLEAR_BOX } from "../../../server/backends/remoteHost/terminalInput.js";
import { PASTE_END, PASTE_START } from "../../../common/bracketedPaste.js";

const SESSION = "s1";

function setup() {
  const host = { idle: true, prompts: 3 };
  const gate = createChatClearGate({ idle: () => host.idle, promptCount: () => host.prompts });
  return { host, gate };
}

it.each<[WriteOutcome, number]>([
  ["written", 1],
  ["unsure", 1],
  ["refused", 0],
])("a paste that is %s uses the idle state up %i times", (outcome, times) => {
  const sent = vi.fn();
  expect(notingPastes(() => outcome, { sent })("s", `${PASTE_START}x${PASTE_END}`)).toBe(outcome);
  expect(sent).toHaveBeenCalledTimes(times);
});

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
    host.prompts += 1; // the prompt hook arrived
    host.idle = false; // its turn is running
    expect(gate.mayClear(SESSION)).toBe(false);
    host.idle = true; // and has ended
    expect(gate.mayClear(SESSION)).toBe(true);
  });

  it("gets its allowance back after a follow-up whose text the header would not show", () => {
    // "continue" after a meaningful prompt: the header keeps the earlier text, so a gate that
    // compared prompt TEXT saw no new turn and never cleared again. A count does not care what was said.
    const { host, gate } = setup();
    gate.sent(SESSION);
    host.prompts += 1;
    host.idle = true;
    expect(gate.mayClear(SESSION)).toBe(true);
  });

  it("starts clean when the session is reaped and its id reused", () => {
    // A restart keeps the session id and counts prompts from zero. The host drops the gate's memory
    // with the count; left behind, 5 would never again be passed by a count that restarted at 0.
    const host = { idle: true, prompts: 5 };
    const memory = new Map<string, number>();
    const gate = createChatClearGate({ idle: () => host.idle, promptCount: () => host.prompts }, memory);
    gate.sent(SESSION);
    memory.delete(SESSION); // what lifecycle.ts does beside promptCounts
    host.prompts = 0;
    expect(gate.mayClear(SESSION)).toBe(true);
  });

  it("keeps each session's sends apart", () => {
    const { gate } = setup();
    gate.sent(SESSION);
    expect(gate.mayClear("another")).toBe(true);
  });

  // The two host senders share a queue, which holds a send only until the one before it has pressed
  // Enter — not until the turn that started has reported. So the reply's paste has to use up the
  // idle state too, or the chat message queued behind it is cleared for: a Ctrl-C into that turn.
  it("is used up by another sender's paste, so a chat message queued behind it does not clear", async () => {
    const { gate } = setup();
    const writes: string[] = [];
    const chains = new Map<string, Promise<void>>();
    const write = notingPastes((_id, chunk) => (writes.push(chunk), "written"), gate);
    const shared = { chains, writeToSession: write, scheduleSubmit: (submit: () => void) => submit() };
    const board = createTerminalInputSender(shared);
    const chat = createTerminalInputSender({ ...shared, canClearBox: (id) => gate.mayClear(id) });
    await Promise.all([board(SESSION, "from the board"), chat(SESSION, "from the chat")]);
    expect(writes).toEqual([`${PASTE_START}from the board${PASTE_END}`, "\r", `${PASTE_START}from the chat${PASTE_END}`, "\r"]);
    expect(writes.join("")).not.toContain(CLEAR_BOX);
  });

  it("is still there for a chat message with nothing ahead of it", async () => {
    const { gate } = setup();
    const writes: string[] = [];
    const chat = createTerminalInputSender({
      writeToSession: notingPastes((_id, chunk) => (writes.push(chunk), "written"), gate),
      canClearBox: (id) => gate.mayClear(id),
      scheduleSubmit: (submit) => submit(),
    });
    await chat(SESSION, "hello");
    expect(writes[0]).toBe(`${CLEAR_BOX}${PASTE_START}hello${PASTE_END}`);
  });
});

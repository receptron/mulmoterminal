import { describe, it, expect } from "vitest";
import { slotMismatch } from "../../../src/composables/slotMismatch";
import type { RunCommand } from "../../../src/components/runCommand";

const A = "11111111-2222-4333-8444-555555555555";
const B = "66666666-7777-4888-8999-aaaaaaaaaaaa";
const BUILD: RunCommand = { source: "script", index: 0, label: "build", cwd: "/w" };
const TEST: RunCommand = { source: "script", index: 1, label: "test", cwd: "/w" };
const IDS = [null, A, B];
const COMMANDS = [null, BUILD, TEST];

describe("slotMismatch", () => {
  // With the command unchanged, the session rule the slot has always followed (#1533, #1534).
  const sameCommandCases = IDS.flatMap((held) => IDS.flatMap((asked) => COMMANDS.map((command) => ({ held, asked, command }))));
  it("reconnects for a named session the slot is not running, and reuses otherwise", () => {
    sameCommandCases.forEach(({ held, asked, command }) => {
      const expected = asked !== null && held !== asked;
      expect(slotMismatch({ held: { sessionId: held, command }, asked: { sessionId: asked, command } })).toBe(expected);
    });
  });

  it("reconnects a slot running another command, or none, whatever the sessions say", () => {
    expect(slotMismatch({ held: { sessionId: null, command: BUILD }, asked: { sessionId: null, command: TEST } })).toBe(true);
    expect(slotMismatch({ held: { sessionId: A, command: null }, asked: { sessionId: null, command: BUILD } })).toBe(true);
    expect(slotMismatch({ held: { sessionId: null, command: BUILD }, asked: { sessionId: null, command: null } })).toBe(true);
  });

  it("reuses a slot running the same command", () => {
    expect(slotMismatch({ held: { sessionId: null, command: BUILD }, asked: { sessionId: null, command: { ...BUILD, label: "renamed" } } })).toBe(false);
  });
});

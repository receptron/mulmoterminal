// @vitest-environment node
// Whether a cell asks for a session that was closed under it, and what the log of closes says (#4216).
import { describe, expect, it } from "vitest";
import { closedLine, closedWhileHeld, parseClosedLog, parseHeldMs, REOPENED } from "../../../server/session/closed-session-rules.js";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const NOW = 1_000_000;

describe("closedWhileHeld", () => {
  it.each([
    { name: "a cell that held it before the close", closedAt: NOW - 50, heldMs: 100, expected: true },
    { name: "a cell that began to hold it after the close", closedAt: NOW - 100, heldMs: 50, expected: false },
    { name: "a cell given it at the very instant of the close", closedAt: NOW - 50, heldMs: 50, expected: false },
    { name: "a session never closed", closedAt: undefined, heldMs: NOW, expected: false },
    { name: "a session that runs again", closedAt: REOPENED, heldMs: NOW, expected: false },
    // A cell saved before the time was kept says it has held the session since 1970, by its own clock.
    { name: "a session that runs again, asked by a browser whose clock is ahead", closedAt: REOPENED, heldMs: NOW + 1, expected: false },
    { name: "a cell saved before the time was kept", closedAt: NOW - 50, heldMs: NOW, expected: true },
  ])("is $expected for $name", ({ closedAt, heldMs, expected }) => {
    expect(closedWhileHeld(closedAt, heldMs, NOW)).toBe(expected);
  });
});

describe("parseHeldMs", () => {
  it.each([
    ["0", 0],
    ["1500", 1500],
    [null, null],
    ["", null],
    ["-1", null],
    ["1.5", null],
    ["1e3", null],
    ["soon", null],
    ["99999999999999999999", null],
  ])("reads %j as %j", (raw, expected) => {
    expect(parseHeldMs(raw)).toBe(expected);
  });
});

describe("the log of closed sessions", () => {
  it("gives each session its last line", () => {
    const log = [closedLine(A, 10), closedLine(B, 20), closedLine(A, REOPENED), closedLine(B, 30)].join("");
    expect([...parseClosedLog(log)]).toEqual([
      [A, REOPENED],
      [B, 30],
    ]);
  });

  it("reads past an empty file, a torn line and one with anything else in it", () => {
    expect(parseClosedLog("").size).toBe(0);
    const torn = `\n${A}\n${A} \n${A} 1x\nnot-an-id 5\n${A} 5 6\n 7\n../../etc 8`;
    expect(parseClosedLog(torn).size).toBe(0);
    // A write cut short does not take the next one with it: each line brings its own line break.
    expect([...parseClosedLog(`\n${A.slice(0, 9)}${closedLine(B, 20)}`)]).toEqual([[B, 20]]);
  });
});

// @vitest-environment node
// What the log of closed sessions says (#4216).
import { describe, expect, it } from "vitest";
import { closedLine, openedLine, parseClosedLog } from "../../../server/session/closed-session-rules.js";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";

describe("the log of closed sessions", () => {
  it("goes by each session's last line", () => {
    const log = [closedLine(A), closedLine(B), openedLine(A), openedLine(B), closedLine(B)].join("");
    expect([...parseClosedLog(log)]).toEqual([B]);
  });

  it("reads past an empty file, and a line with anything else in it", () => {
    expect(parseClosedLog("").size).toBe(0);
    const other = `\n${A}\n${A} \n${A} 1\nnot-an-id closed\n${A} closed 6\n closed\n../../etc closed`;
    expect(parseClosedLog(other).size).toBe(0);
  });

  // Wherever a write is cut short, it says nothing and does not take the next one with it.
  it.each([closedLine(A), openedLine(A)])("ignores every torn piece of %j", (line) => {
    const pieces = Array.from({ length: line.length }, (_, end) => line.slice(0, end));
    pieces.forEach((piece) => {
      expect([...parseClosedLog(`${piece}${closedLine(B)}`)]).toEqual([B]);
      expect([...parseClosedLog(`${closedLine(A)}${piece}`)]).toEqual([A]);
      expect([...parseClosedLog(`${openedLine(A)}${piece}`)]).toEqual([]);
    });
  });
});

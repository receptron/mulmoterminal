import { describe, expect, it } from "vitest";
import { sessionStarting } from "../../../src/components/chatStarting";

describe("sessionStarting", () => {
  it("is not decided before the conversation has been read", () => {
    expect(sessionStarting(false, null, 0)).toBe(false);
  });

  it("holds while a readable conversation has no turn", () => {
    expect(sessionStarting(true, "none", 0)).toBe(true);
    expect(sessionStarting(true, "ok", 0)).toBe(true);
    expect(sessionStarting(true, "cleared", 0)).toBe(true);
  });

  it("ends with the first turn", () => {
    expect(sessionStarting(true, "ok", 1)).toBe(false);
  });

  it("is not claimed for a conversation that cannot be read here", () => {
    expect(sessionStarting(true, "too-large", 0)).toBe(false);
    expect(sessionStarting(true, "not-supported", 0)).toBe(false);
  });
});

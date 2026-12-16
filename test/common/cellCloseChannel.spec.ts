// The cell-close push names a session by `sessionId` and nothing else (#4073).
import { describe, it, expect } from "vitest";
import { isCellCloseEvent } from "../../common/cellCloseChannel";

describe("isCellCloseEvent", () => {
  it("accepts an event naming a session", () => {
    expect(isCellCloseEvent({ sessionId: "s-1" })).toBe(true);
  });

  it.each([{ id: "s-1" }, { session: "s-1" }, { sessionId: 1 }, { sessionId: null }, {}, null, undefined, "s-1", ["s-1"]])("rejects %j", (data) => {
    expect(isCellCloseEvent(data)).toBe(false);
  });
});

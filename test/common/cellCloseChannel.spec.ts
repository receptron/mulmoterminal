// The cell-close push names a session by `sessionId` (#4073), and which of the server's closes it is by `close` (#4216).
import { describe, it, expect } from "vitest";
import { isCellCloseEvent } from "../../common/cellCloseChannel";

describe("isCellCloseEvent", () => {
  it("accepts an event naming a session", () => {
    expect(isCellCloseEvent({ sessionId: "s-1" })).toBe(true);
    expect(isCellCloseEvent({ sessionId: "s-1", close: 3 })).toBe(true);
  });

  it.each(["3", null, {}])("rejects a close numbered %j", (close) => {
    expect(isCellCloseEvent({ sessionId: "s-1", close })).toBe(false);
  });

  it.each([{ id: "s-1" }, { session: "s-1" }, { sessionId: 1 }, { sessionId: null }, {}, null, undefined, "s-1", ["s-1"]])("rejects %j", (data) => {
    expect(isCellCloseEvent(data)).toBe(false);
  });
});

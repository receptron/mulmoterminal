// @vitest-environment node
// The server's cell-close decision, announced by session id (#4073).
import { describe, it, expect, vi, afterEach } from "vitest";
import { announceCellClose, onCellCloseDecided } from "../../../server/session/cell-close-announce.js";

afterEach(() => {
  onCellCloseDecided(null);
  vi.restoreAllMocks();
});

describe("announceCellClose", () => {
  it("hands the session id to the listener", () => {
    const heard: string[] = [];
    onCellCloseDecided((id) => heard.push(id));
    announceCellClose("s-1");
    expect(heard).toEqual(["s-1"]);
  });

  it("does nothing before a listener is set", () => {
    expect(() => announceCellClose("s-1")).not.toThrow();
  });

  // The close itself has already happened; a failing announcement must not undo the route's answer.
  it("logs a listener that throws instead of throwing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onCellCloseDecided(() => {
      throw new Error("pub/sub down");
    });
    expect(() => announceCellClose("s-1")).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("s-1"));
  });
});

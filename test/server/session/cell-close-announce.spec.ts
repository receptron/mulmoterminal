// @vitest-environment node
// The server's cell-close decision, announced by session id (#4073).
import { describe, it, expect, vi, afterEach } from "vitest";
import { announceCellClose, onCellCloseDecided } from "../../../server/session/cell-close-announce.js";

afterEach(() => {
  onCellCloseDecided(null);
  vi.restoreAllMocks();
});

describe("announceCellClose", () => {
  it("hands the session and the decision's id to the listener", () => {
    const heard: unknown[] = [];
    onCellCloseDecided((event) => heard.push(event));
    announceCellClose("s-1", "k-1");
    expect(heard).toEqual([{ sessionId: "s-1", closeId: "k-1" }]);
  });

  it("does nothing before a listener is set", () => {
    expect(() => announceCellClose("s-1", "k-1")).not.toThrow();
  });

  // The close itself has already happened; a failing announcement must not undo the route's answer.
  it("logs a listener that throws instead of throwing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onCellCloseDecided(() => {
      throw new Error("pub/sub down");
    });
    expect(() => announceCellClose("s-1", "k-1")).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("s-1"));
  });
});

describe("publishCellClosesOn — the production wiring", () => {
  it("publishes each decision on the cell-close channel, by session id", async () => {
    const { CELL_CLOSE_CHANNEL } = await import("../../../common/cellCloseChannel.js");
    const { publishCellClosesOn } = await import("../../../server/session/cell-close-announce.js");
    const published: Array<{ channel: string; data: unknown }> = [];
    publishCellClosesOn((channel, data) => published.push({ channel, data }));
    announceCellClose("s-1", "k-1");
    expect(published).toEqual([{ channel: CELL_CLOSE_CHANNEL, data: { sessionId: "s-1", closeId: "k-1" } }]);
  });

  // The server must actually install it; a listener set only by these specs would leave every grid deaf.
  it("is installed by the server entry point", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(new URL("../../../server/index.ts", import.meta.url), "utf8");
    const code = source.split("\n").filter((line) => !line.trim().startsWith("//"));
    expect(code.some((line) => /^publishCellClosesOn\(\(channel, data\) => pubsub\?\.publish\(channel, data\)\);$/.test(line.trim()))).toBe(true);
  });
});

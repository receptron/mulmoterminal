// @vitest-environment node
// The server's cell-close decision, announced by session id (#4073).
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { closeMark, closedSessionsHydrated, forgetSessionClosed, lastCloseOf, rememberSessionEnded } from "../../../server/session/closed-sessions.js";
import { announceCellClose, announceOnceTmuxLacks, onCellCloseDecided } from "../../../server/session/cell-close-announce.js";

await closedSessionsHydrated;

afterEach(() => {
  onCellCloseDecided(null);
  vi.restoreAllMocks();
});

describe("announceCellClose", () => {
  it("hands the session to the listener", () => {
    const heard: unknown[] = [];
    onCellCloseDecided((event) => heard.push(event));
    announceCellClose("s-1");
    expect(heard).toEqual([{ sessionId: "s-1", close: closeMark(0) }]);
    rememberSessionEnded("s-1");
    announceCellClose("s-1");
    expect(heard[1]).toEqual({ sessionId: "s-1", close: closeMark(lastCloseOf("s-1")) });
    expect(lastCloseOf("s-1")).toBeGreaterThan(0);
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

describe("announceOnceTmuxLacks", () => {
  beforeEach(() => rememberSessionEnded("s-1"));

  // The cell it would close is the new one (#4216).
  it("says nothing of a session opened again before tmux answered", async () => {
    const heard: string[] = [];
    await announceOnceTmuxLacks(
      "s-1",
      async () => {
        forgetSessionClosed("s-1");
        return [];
      },
      (id) => heard.push(id),
    );
    expect(heard).toEqual([]);
  });

  it.each([
    { name: "tmux answered without it", held: ["other"], told: ["s-1"] },
    { name: "tmux still holds it", held: ["s-1"], told: [] },
    { name: "tmux could not answer", held: null, told: [] },
  ])("$name → told $told", async ({ held, told }) => {
    const heard: string[] = [];
    await announceOnceTmuxLacks(
      "s-1",
      async () => held,
      (id) => heard.push(id),
    );
    expect(heard).toEqual(told);
  });

  it("logs a probe that throws, and announces nothing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const heard: string[] = [];
    await announceOnceTmuxLacks(
      "s-1",
      () => Promise.reject(new Error("boom")),
      (id) => heard.push(id),
    );
    expect(heard).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("s-1"));
  });

  it("publishes through the module's listener by default", async () => {
    const heard: unknown[] = [];
    onCellCloseDecided((event) => heard.push(event));
    await announceOnceTmuxLacks("s-1", async () => []);
    expect(heard).toEqual([{ sessionId: "s-1", close: closeMark(lastCloseOf("s-1")) }]);
  });
});

describe("publishCellClosesOn — the production wiring", () => {
  it("publishes each decision on the cell-close channel, by session id", async () => {
    const { CELL_CLOSE_CHANNEL } = await import("../../../common/cellCloseChannel.js");
    const { publishCellClosesOn } = await import("../../../server/session/cell-close-announce.js");
    const published: Array<{ channel: string; data: unknown }> = [];
    publishCellClosesOn((channel, data) => published.push({ channel, data }));
    announceCellClose("s-1");
    expect(published).toEqual([{ channel: CELL_CLOSE_CHANNEL, data: { sessionId: "s-1", close: closeMark(lastCloseOf("s-1")) } }]);
  });

  // The server must actually install it; a listener set only by these specs would leave every grid deaf.
  it("is installed by the server entry point", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(new URL("../../../server/index.ts", import.meta.url), "utf8");
    const code = source.split("\n").filter((line) => !line.trim().startsWith("//"));
    expect(code.some((line) => /^publishCellClosesOn\(\(channel, data\) => pubsub\?\.publish\(channel, data\)\);$/.test(line.trim()))).toBe(true);
  });
});

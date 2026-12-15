import { describe, it, expect } from "vitest";
import { replyStripSession, type ReplyStripState } from "../../../src/components/replyStripSession";

const settled: ReplyStripState = { paneCellUid: 1, paneUid: 1, paneCwd: "/proj", paneHost: null, paneCellCwd: "/proj", paneCellSessionId: "s1" };

describe("which session the reply strip is about", () => {
  it("is the selected cell's once the pane is on it, here, at its directory", () => {
    expect(replyStripSession(settled)).toBe("s1");
  });

  it.each<[string, Partial<ReplyStripState>]>([
    ["the pane stayed on another cell (a refused re-root)", { paneUid: 2 }],
    ["no cell is selected", { paneCellUid: null }],
    ["the pane is rooted for a remote host", { paneHost: "box" }],
    ["the pane has not opened yet", { paneCwd: null }],
    ["the pane is rooted elsewhere", { paneCwd: "/other" }],
    ["the cell has no session here", { paneCellSessionId: null }],
  ])("is none when %s", (_, change) => {
    expect(replyStripSession({ ...settled, ...change })).toBeNull();
  });
});

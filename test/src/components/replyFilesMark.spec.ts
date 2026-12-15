import { describe, expect, it } from "vitest";
import { replyFilesKey, replyFilesMarkCount, replyFilesSeen, type ReplyFilesMarkState } from "../../../src/components/replyFilesMark";

const A = ["/w/out/a.mp4", "/w/out/b.html"];
const B = ["/w/out/c.mp4"];
const state = (over: Partial<ReplyFilesMarkState>): ReplyFilesMarkState => ({ files: A, paneOpenHere: false, seenKey: null, ...over });

describe("replyFilesMarkCount", () => {
  it("counts the files of a reply nobody has looked at", () => {
    expect(replyFilesMarkCount(state({}))).toBe(A.length);
  });
  it("is hidden when the reply named no files", () => {
    expect(replyFilesMarkCount(state({ files: [] }))).toBe(0);
  });
  it("is hidden while the Files pane is open on the cell, where the strip already shows them", () => {
    expect(replyFilesMarkCount(state({ paneOpenHere: true }))).toBe(0);
  });
  it("stays hidden for files already seen", () => {
    expect(replyFilesMarkCount(state({ seenKey: replyFilesKey(A) }))).toBe(0);
  });
  it("comes back when a later reply names other files", () => {
    expect(replyFilesMarkCount(state({ files: B, seenKey: replyFilesKey(A) }))).toBe(B.length);
  });
  it("treats a reordered set as new: the strip shows them in reply order", () => {
    expect(replyFilesMarkCount(state({ files: [...A].reverse(), seenKey: replyFilesKey(A) }))).toBe(A.length);
  });
});

describe("replyFilesSeen", () => {
  it("records the files on show while the pane is open", () => {
    expect(replyFilesSeen(state({ paneOpenHere: true }))).toBe(replyFilesKey(A));
  });
  it("keeps the previous record while the pane is closed", () => {
    expect(replyFilesSeen(state({ files: B, seenKey: replyFilesKey(A) }))).toBe(replyFilesKey(A));
    expect(replyFilesSeen(state({}))).toBeNull();
  });
  it("does not forget a set when the pane opens over an empty read", () => {
    expect(replyFilesSeen(state({ files: [], paneOpenHere: true, seenKey: replyFilesKey(A) }))).toBe(replyFilesKey(A));
  });
  it("never lets a seen set hide the mark for a different one", () => {
    const seenA = replyFilesSeen(state({ paneOpenHere: true }));
    expect(replyFilesMarkCount(state({ files: B, seenKey: seenA }))).toBe(B.length);
    expect(replyFilesMarkCount(state({ files: A, seenKey: seenA }))).toBe(0);
  });
});

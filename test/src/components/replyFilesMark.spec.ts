import { describe, expect, it } from "vitest";
import { replyFilesKey, replyFilesMarkCount, seenFromStrip } from "../../../src/components/replyFilesMark";

const A = ["/w/out/a.mp4", "/w/out/b.html"];
const B = ["/w/out/c.mp4"];
const visible = { paneOnScreen: true, stripSession: "s1" };

describe("replyFilesMarkCount", () => {
  it("counts the files of a reply nobody has seen", () => {
    expect(replyFilesMarkCount(A, null)).toBe(A.length);
    expect(replyFilesMarkCount(A, undefined)).toBe(A.length);
  });
  it("is hidden when the reply named no files", () => {
    expect(replyFilesMarkCount([], null)).toBe(0);
    expect(replyFilesMarkCount([], replyFilesKey(A))).toBe(0);
  });
  it("stays hidden for the set already seen, and comes back for another", () => {
    expect(replyFilesMarkCount(A, replyFilesKey(A))).toBe(0);
    expect(replyFilesMarkCount(B, replyFilesKey(A))).toBe(B.length);
  });
  it("treats a reordered set as new: the strip shows them in reply order", () => {
    expect(replyFilesMarkCount([...A].reverse(), replyFilesKey(A))).toBe(A.length);
  });
});

describe("replyFilesKey", () => {
  it("tells apart a path holding a newline from two paths (#4065)", () => {
    expect(replyFilesKey(["/a\n/b"])).not.toBe(replyFilesKey(["/a", "/b"]));
  });
});

describe("seenFromStrip", () => {
  it("records what the strip rendered while it is on screen for that session", () => {
    expect(seenFromStrip({ session: "s1", files: A }, visible)).toEqual({ session: "s1", key: replyFilesKey(A) });
  });
  it("records nothing while the strip shows no files, or nothing at all", () => {
    expect(seenFromStrip({ session: "s1", files: [] }, visible)).toBeNull();
    expect(seenFromStrip(null, visible)).toBeNull();
  });
  it("records nothing while the pane is off screen", () => {
    expect(seenFromStrip({ session: "s1", files: A }, { ...visible, paneOnScreen: false })).toBeNull();
  });
  it("records nothing for a session the strip is no longer about, or while it is about none", () => {
    expect(seenFromStrip({ session: "s1", files: A }, { ...visible, stripSession: "s2" })).toBeNull();
    expect(seenFromStrip({ session: "s1", files: A }, { ...visible, stripSession: null })).toBeNull();
  });
});

// @vitest-environment node
import { describe, it, expect } from "vitest";
import { replyFiles, MAX_REPLY_FILES, MAX_CANDIDATES } from "../../../../server/session/transcript/reply-files";

const onDisk = (files: string[]) => ({
  home: "/home/u",
  windowsPaths: false,
  isFile: async (absPath: string) => files.includes(absPath),
});

describe("the files a reply names that are there to open", () => {
  it("resolves relative paths from the session's directory and ~/ from home, keeping those that exist", async () => {
    const reply = "Wrote [page](out/page.html), ~/Movies/clip.mp4 and /tmp/gone.png.";
    expect(await replyFiles(reply, "/proj", onDisk(["/proj/out/page.html", "/home/u/Movies/clip.mp4"]))).toEqual([
      "/proj/out/page.html",
      "/home/u/Movies/clip.mp4",
    ]);
  });

  it("names a file once when two spellings reach it", async () => {
    expect(await replyFiles("[a](./out/a.md) and /proj/out/a.md", "/proj", onDisk(["/proj/out/a.md"]))).toEqual(["/proj/out/a.md"]);
  });

  it("treats a failed lookup as not there", async () => {
    const deps = { home: "/home/u", windowsPaths: false, isFile: async () => Promise.reject(new Error("EACCES")) };
    expect(await replyFiles("see /tmp/a.md", "/proj", deps)).toEqual([]);
  });

  it("answers nothing for no reply", async () => {
    expect(await replyFiles(null, "/proj", onDisk([]))).toEqual([]);
    expect(await replyFiles("", "/proj", onDisk([]))).toEqual([]);
  });

  it("stops at the strip's limit", async () => {
    const names = Array.from({ length: MAX_REPLY_FILES + 5 }, (_, i) => `out/f${i}.md`);
    const files = await replyFiles(names.join("\n"), "/proj", onDisk(names.map((n) => `/proj/${n}`)));
    expect(files).toHaveLength(MAX_REPLY_FILES);
    expect(files[0]).toBe("/proj/out/f0.md");
  });

  it("resolves a Windows reply against a Windows directory", async () => {
    const deps = { home: "C:\\Users\\u", windowsPaths: true, isFile: async (p: string) => p === "C:\\proj\\out\\a.html" };
    expect(await replyFiles("[a](out/a.html)", "C:\\proj", deps)).toEqual(["C:\\proj\\out\\a.html"]);
  });

  it("never looks a network name up, on either platform", async () => {
    const looked: string[] = [];
    const record = async (absPath: string) => (looked.push(absPath), true);
    const reply = "[a](//example.invalid/share/page.html) and \\\\host\\share\\b.html";
    await replyFiles(reply, "C:\\proj", { home: "C:\\Users\\u", windowsPaths: true, isFile: record });
    await replyFiles(reply, "/proj", { home: "/home/u", windowsPaths: false, isFile: record });
    expect(looked).toEqual([]);
  });

  it("never asks Windows about a device name, by the file API's rule", async () => {
    const looked: string[] = [];
    const reply = "[a](NUL.txt) [b](C:/dir/CON.md) [c](aux) [d](out/lpt\u00b9.log) [e](conout$) and out\\com1.log, but [f](COM0.txt)";
    await replyFiles(reply, "C:\\proj", { home: "C:\\Users\\u", windowsPaths: true, isFile: async (p) => (looked.push(p), true) });
    expect(looked).toEqual(["C:\\proj\\COM0.txt"]);
  });

  it("asks POSIX about a name Windows reserves, which is ordinary there", async () => {
    const looked: string[] = [];
    await replyFiles("[a](con.md)", "/proj", { home: "/home/u", windowsPaths: false, isFile: async (p) => (looked.push(p), true) });
    expect(looked).toEqual(["/proj/con.md"]);
  });

  // The pane reads a backslash as a separator, so the file checked here would not be the one opened.
  it("never offers a POSIX name holding a backslash, nor reads ~\\ as home there", async () => {
    const looked: string[] = [];
    await replyFiles("[a](a%5C..%5Cother.md) [b](~%5Cnotes.md)", "/proj", {
      home: "/home/u",
      windowsPaths: false,
      isFile: async (p) => (looked.push(p), true),
    });
    expect(looked).toEqual([]);
  });

  it("never offers a file in a folder named ~, which the pane would read as home", async () => {
    const looked: string[] = [];
    await replyFiles("[a](./~/a.md) and /home/u/x/~/b.md", "/home/u", { home: "/home/u", windowsPaths: false, isFile: async (p) => (looked.push(p), true) });
    expect(looked).toEqual([]);
  });

  it("offers nothing under a POSIX folder whose name holds a backslash", async () => {
    const looked: string[] = [];
    await replyFiles("[x](/tmp/a/b/x.md) and out/y.md", "/tmp/a\\b", { home: "/home/u", windowsPaths: false, isFile: async (p) => (looked.push(p), true) });
    expect(looked).toEqual([]);
  });

  it("does not look up a name that only becomes a network path once resolved", async () => {
    const looked: string[] = [];
    await replyFiles("[a](out/a.html)", "\\\\srv\\share\\proj", { home: "C:\\Users\\u", windowsPaths: true, isFile: async (p) => (looked.push(p), true) });
    expect(looked).toEqual([]);
  });

  it("looks up a bounded number of names however many the reply holds", async () => {
    const looked: string[] = [];
    const names = Array.from({ length: 500 }, (_, i) => `out/f${i}.md`);
    await replyFiles(names.join("\n"), "/proj", { home: "/home/u", windowsPaths: false, isFile: async (p) => (looked.push(p), false) });
    expect(looked).toEqual(names.slice(0, MAX_CANDIDATES).map((name) => `/proj/${name}`));
  });

  // A link far along a line, or one whose text also appears as code earlier, must keep its place.
  it("keeps a late link in its place, so it does not push an earlier file off the strip", async () => {
    const earlier = Array.from({ length: MAX_REPLY_FILES }, (_, i) => `out/${i}.md`);
    const reply = `${earlier.join(" ")} ${"word ".repeat(820)}[a](last.md "see docs/z.md")`;
    const files = await replyFiles(reply, "/proj", onDisk([...earlier, "last.md", "docs/z.md"].map((name) => `/proj/${name}`)));
    expect(files).toEqual(earlier.map((name) => `/proj/${name}`));
  });

  it("keeps the earliest file when the reply names more than the strip holds", async () => {
    const links = Array.from({ length: MAX_REPLY_FILES }, (_, i) => `[l](out/l${i}.md)`).join(" ");
    const files = await replyFiles(`out/first.md ${links}`, "/proj", { home: "/home/u", windowsPaths: false, isFile: async () => true });
    expect(files[0]).toBe("/proj/out/first.md");
    expect(files).toHaveLength(MAX_REPLY_FILES);
  });
});

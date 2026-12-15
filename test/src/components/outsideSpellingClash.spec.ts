import { describe, it, expect } from "vitest";
import { clashableHead, clashingRootFolder } from "../../../src/components/outsideSpellingClash";
import type { ListingEntry } from "../../../src/components/filesTreeCache";

const dir = (name: string): ListingEntry => ({ name, dir: true, size: 0 });
const file = (name: string): ListingEntry => ({ name, dir: false, size: 1 });

describe("clashableHead (#4078)", () => {
  it.each([
    ["~/a.md", "~"],
    ["~/deep/b.txt", "~"],
    ["~\\a.md", "~"],
    ["~\\deep\\b.txt", "~"],
    ["C:/a.md", "C:"],
    ["z:/x/y.png", "z:"],
  ])("names the head a root folder could share: %s", (path, head) => {
    expect(clashableHead(path)).toBe(head);
  });

  it.each(["/etc/hosts", "/~/a.md", "a.md", "docs/~/a.md", "~", "~a/b.md", "C:", "CD:/a.md", "./~/a.md", "", "1:/a.md"])("names nothing for %s", (path) => {
    expect(clashableHead(path)).toBeNull();
  });
});

describe("clashingRootFolder (#4078)", () => {
  it("names a folder at the root called ~ for a ~/ path", () => {
    expect(clashingRootFolder("~/a.md", [file("x.md"), dir("~")])).toBe("~");
  });

  it("names a folder at the root called C: for a C:/ path", () => {
    expect(clashingRootFolder("C:/a.md", [dir("C:")])).toBe("C:");
  });

  it("is null when the root has no such folder", () => {
    expect(clashingRootFolder("~/a.md", [dir("docs"), dir("~~"), dir("home")])).toBeNull();
    expect(clashingRootFolder("~/a.md", [])).toBeNull();
  });

  it("is null when the root's ~ is a file, which nothing can be under", () => {
    expect(clashingRootFolder("~/a.md", [file("~")])).toBeNull();
  });

  it("names a root entry spelled exactly like a backslash path, which the server reads as home's", () => {
    expect(clashingRootFolder("~\\a.md", [file("~\\a.md")])).toBe("~\\a.md");
    expect(clashingRootFolder("~\\a.md", [file("a.md")])).toBeNull();
    expect(clashingRootFolder("~/a.md", [file("~/a.md")])).toBeNull();
  });

  it("is null for an absolute path, which no folder name can spell", () => {
    expect(clashingRootFolder("/a.md", [dir(""), dir("/")])).toBeNull();
  });

  it("compares the drive letter exactly", () => {
    expect(clashingRootFolder("C:/a.md", [dir("c:")])).toBeNull();
  });

  it("is null for an in-root path", () => {
    expect(clashingRootFolder("docs/a.md", [dir("docs")])).toBeNull();
  });
});

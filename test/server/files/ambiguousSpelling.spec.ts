// @vitest-environment node
import { describe, it, expect } from "vitest";
import path from "node:path";
import { ambiguousRootEntry, type EntryKind, type SpelledRequest } from "../../../server/files/ambiguousSpelling";

const PROJ = path.resolve("/proj");
const HOME = path.resolve("/home/me");

/** A disk holding exactly `entries` (absolute path → kind). */
function context(entries: Record<string, EntryKind>, base = PROJ) {
  return {
    base,
    rootOf: (within: string) => (within === "" || !path.isAbsolute(within) ? PROJ : within),
    kindOf: (abs: string): EntryKind => entries[abs] ?? null,
    backslashNames: true,
  };
}

const rebased = (cwd: string, file: string, within: string | null = PROJ): SpelledRequest => ({ cwd, path: file, within });
const inRoot = (file: string): SpelledRequest => ({ cwd: PROJ, path: file, within: null });

describe("ambiguousRootEntry", () => {
  const tildeDir = { [path.join(PROJ, "~")]: "dir" as const };

  it.each([
    ["~", "a.md"],
    ["~/deep", "b.txt"],
    ["~\\deep", "b.txt"],
  ])("names the root's ~ folder for a home file rebased to cwd=%s", (cwd, file) => {
    expect(ambiguousRootEntry(rebased(cwd, file), { ...context(tildeDir), base: HOME })).toBe("~");
  });

  it("names a root folder named like the drive", () => {
    expect(ambiguousRootEntry(rebased("C:/other", "a.md"), { ...context({ [path.join(PROJ, "C:")]: "dir" }), base: "C:/other" })).toBe("C:");
  });

  it("uses the server's default root when the pane names none", () => {
    expect(ambiguousRootEntry(rebased("~", "a.md", ""), { ...context(tildeDir), base: HOME })).toBe("~");
  });

  it.each([
    ["the pane did not say which root it is on", rebased("~", "a.md", null)],
    ["the file is outside under an absolute directory", rebased("/elsewhere", "a.md")],
    ["the drive head is longer than a letter", rebased("CD:/x", "a.md")],
    ["the head only starts like ~", rebased("~a/b", "c.md")],
  ])("names nothing when %s", (_why, request) => {
    expect(ambiguousRootEntry(request, { ...context({ ...tildeDir, [path.join(PROJ, "C:")]: "dir" }), base: HOME })).toBeNull();
  });

  it("names nothing when the root's ~ is a file, which nothing can be under", () => {
    expect(ambiguousRootEntry(rebased("~", "a.md"), { ...context({ [path.join(PROJ, "~")]: "file" }), base: HOME })).toBeNull();
  });

  it("names nothing when the root has no such folder", () => {
    expect(ambiguousRootEntry(rebased("~", "a.md"), { ...context({ [path.join(PROJ, "docs")]: "dir" }), base: HOME })).toBeNull();
  });

  it("names a POSIX entry spelled with backslashes that the pane folded to the rebased path", () => {
    const literal = path.join(PROJ, "~\\deep\\a.md");
    expect(ambiguousRootEntry(rebased("~/deep", "a.md"), { ...context({ [literal]: "file" }), base: HOME })).toBe("~\\deep\\a.md");
  });

  it.each(["~", "~/a.md", "~\\a.md"])("names the root's ~ folder for the in-root path %s, which would be read from home", (file) => {
    expect(ambiguousRootEntry(inRoot(file), context(tildeDir))).toBe("~");
  });

  it("names a root entry spelled exactly like a backslash path", () => {
    expect(ambiguousRootEntry(inRoot("~\\a.md"), context({ [path.join(PROJ, "~\\a.md")]: "file" }))).toBe("~\\a.md");
  });

  it.each(["a.md", "docs/~/a.md", "./~/a.md", "~a/b.md", "~~/a.md"])("names nothing for the in-root path %s", (file) => {
    expect(ambiguousRootEntry(inRoot(file), context({ ...tildeDir, [path.join(PROJ, "~~")]: "dir" }))).toBeNull();
  });

  it("names nothing for an in-root ~ path when the root has neither", () => {
    expect(ambiguousRootEntry(inRoot("~/a.md"), context({ [path.join(PROJ, "a.md")]: "file" }))).toBeNull();
  });

  it.each([
    ["a folder spelled with a backslash, holding the file", "~/deep", "a.md", { [path.join(PROJ, "~\\deep")]: "dir" as const }, "~\\deep"],
    ["a drive-headed file spelled with a backslash", "C:/", "a.md", { [path.join(PROJ, "C:\\a.md")]: "file" as const }, "C:\\a.md"],
    ["a deeper folded folder", "~/d/e", "a.md", { [path.join(PROJ, "~\\d\\e")]: "dir" as const }, "~\\d\\e"],
  ])("names %s that a producer folded to slashes", (_what, cwd, file, entries, name) => {
    expect(ambiguousRootEntry(rebased(cwd, file), { ...context(entries), base: HOME })).toBe(name);
  });

  it("does not take a folded FILE for a folder with more path after it", () => {
    expect(ambiguousRootEntry(rebased("~/deep", "a.md"), { ...context({ [path.join(PROJ, "~\\deep")]: "file" }), base: HOME })).toBeNull();
  });

  it("refuses when the root's ~ cannot be told apart from absence", () => {
    expect(ambiguousRootEntry(rebased("~", "a.md"), { ...context({ [path.join(PROJ, "~")]: "unknown" }), base: HOME })).toBe("~");
    expect(ambiguousRootEntry(inRoot("~/a.md"), context({ [path.join(PROJ, "~")]: "unknown" }))).toBe("~");
  });

  it("resolves the pane's root through rootOf, the way the listing does", () => {
    expect(ambiguousRootEntry(rebased("~", "a.md", "relative/dir"), { ...context(tildeDir), base: HOME })).toBe("~");
  });

  it("refuses when the pane's root cannot be resolved, rather than checking another folder", () => {
    expect(ambiguousRootEntry(rebased("~", "a.md"), { ...context({}), base: HOME, rootOf: () => null })).toBe("~");
  });

  it("checks no backslash spelling where backslash separates paths", () => {
    const windows = (entries: Record<string, EntryKind>, base = PROJ) => ({ ...context(entries, base), backslashNames: false });
    expect(ambiguousRootEntry(rebased("~/deep", "a.md"), windows({ [path.join(PROJ, "~\\deep")]: "dir" }, HOME))).toBeNull();
    expect(ambiguousRootEntry(inRoot("~\\a.md"), windows({ [path.join(PROJ, "~\\a.md")]: "file" }))).toBeNull();
    expect(ambiguousRootEntry(rebased("~", "a.md"), windows(tildeDir, HOME))).toBe("~");
  });
});

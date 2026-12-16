import { describe, it, expect } from "vitest";
import { findFilePathLinks } from "../../../common/filePathLinks";
import { resolveLinkPath } from "../../../src/composables/terminalFilePathLinkProvider";
import { pathWithinCwd } from "../../../src/composables/pathWithinCwd";
import { browseQuery } from "../../../src/components/filesPaneApi";
import { resolveRelativeSegments } from "../../../common/resolveRelativeSegments";

// A POSIX name starting `~\` is one file under the cell. Followed from the printed line through the
// recognizer, a click must address that file under the cell — never `cwd=~/`, which the server
// reads from home with nothing left to compare against (#4092).
const CWD = "/proj";

function linkIn(line: string): string {
  const [link] = findFilePathLinks(line);
  if (!link) throw new Error(`no link in ${line}`);
  return link.text;
}

describe("a printed POSIX ~\\ name, from the terminal line to the request", () => {
  it.each([
    ["see ./~\\.\\a.md here", "~\\.\\a.md"],
    ["see /proj/./~\\.\\a.md here", "~\\.\\a.md"],
    ["see d/../~\\\\a.md here", "~\\\\a.md"],
    ["see /proj/~\\d\\..\\a.md here", "~\\d\\..\\a.md"],
    ["see ./~\\folder/a.md here", "~\\folder/a.md"],
  ])("%s opens %s under the cell", (line, name) => {
    const text = linkIn(line);
    expect(pathWithinCwd(text, CWD)).toBe(name);
    const { base, rel, outside } = resolveLinkPath(text, CWD);
    expect(outside).toBe(false);
    const query = new URLSearchParams(browseQuery(base, rel));
    expect(query.get("cwd")).toBe(CWD);
    expect(resolveRelativeSegments(query.get("path") ?? "")).toBe(name);
  });

  // A `\` in the cell's own directory is part of its name too (Codex on #4099).
  it("opens the name under a POSIX cell whose directory holds a backslash", () => {
    const cwd = "/pro\\j";
    const text = linkIn("see /pro\\j/~\\.\\a.md here");
    expect(pathWithinCwd(text, cwd)).toBe("~\\.\\a.md");
    const { base, rel, outside } = resolveLinkPath(text, cwd);
    expect(outside).toBe(false);
    const query = new URLSearchParams(browseQuery(base, rel));
    expect(query.get("cwd")).toBe(cwd);
    expect(query.get("path")).toBe("~\\.\\a.md");
  });

  it.each([
    ["/proj/~\\x/sub", "see ../a.md here", "/proj/~\\x"],
    ["/proj/~\\x", "see /proj/~/x/a.md here", "/proj/~/x"],
  ])("under a cell at %s, %s opens the file it names", (cwd, line, base) => {
    expect(resolveLinkPath(linkIn(line), cwd)).toEqual({ base, rel: "a.md", outside: true });
  });

  it("still opens a printed ~/ path in the home directory", () => {
    expect(resolveLinkPath(linkIn("see ~/a.md here"), CWD)).toEqual({ base: "~/", rel: "a.md", outside: true });
  });
});

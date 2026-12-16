import { describe, it, expect } from "vitest";
import { resolveLinkPath } from "../../../src/composables/terminalFilePathLinkProvider";
import { browseQuery } from "../../../src/components/filesPaneApi";

// A printed POSIX name starting `~\` reaches the server under the cell's directory, where its
// in-root check can refuse it, rather than as `cwd=~/` with nothing to compare against (#4092).
describe("a terminal link to a POSIX ~\\ name", () => {
  it.each(["~\\.\\a.md", "~\\\\a.md", "~\\d\\..\\a.md", "/proj/~\\.\\a.md"])("asks for %s under the cell", (text) => {
    const { base, rel, outside } = resolveLinkPath(text, "/proj");
    expect(outside).toBe(false);
    const query = new URLSearchParams(browseQuery(base, rel));
    expect(query.get("cwd")).toBe("/proj");
    expect(query.get("path")?.startsWith("~\\")).toBe(true);
  });

  it("still opens a printed ~/ path in the home directory", () => {
    const { base, rel, outside } = resolveLinkPath("~/a.md", "/proj");
    expect({ base, rel, outside }).toEqual({ base: "~/", rel: "a.md", outside: true });
  });
});

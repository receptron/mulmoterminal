import { describe, it, expect } from "vitest";
import { pathWithinCwd, rebaseOutsideCwd, underRootAsWritten } from "../../../src/composables/pathWithinCwd";

// #910. This is the gate that decides whether a clicked path can open in the grid's right pane —
// the pane is rooted at its cell's directory and cannot walk above it. A
// wrong `null` costs the user nothing (the click keeps its old route); a wrong path opens
// somebody else's file, so the interesting cases are the ones that LOOK contained.
describe("pathWithinCwd", () => {
  const CWD = "/Users/me/proj";

  it.each([
    ["a relative path", "src/main.ts", "src/main.ts"],
    ["an explicitly-relative path", "./src/main.ts", "src/main.ts"],
    ["an absolute path under the cwd", "/Users/me/proj/src/main.ts", "src/main.ts"],
    ["the cwd's own immediate child", "/Users/me/proj/README.md", "README.md"],
    ["a relative path that doubles back but stays inside", "src/../docs/a.md", "docs/a.md"],
    ["redundant separators", "src//main.ts", "src/main.ts"],
  ])("resolves %s", (_case, token, expected) => {
    expect(pathWithinCwd(token, CWD)).toBe(expected);
  });

  // A plain `startsWith` would accept the sibling directory whose name merely begins with the
  // cwd's — the one containment bug that reads as correct until a real repo has both.
  it("does not mistake a sibling directory for the cwd", () => {
    expect(pathWithinCwd("/Users/me/projector/src/main.ts", CWD)).toBeNull();
    expect(pathWithinCwd("/Users/me/proj2/a.ts", CWD)).toBeNull();
  });

  it.each([
    ["an unrelated absolute path", "/etc/passwd"],
    ["a parent escape", "../outside.ts"],
    ["a deep parent escape", "src/../../outside.ts"],
    ["an absolute path that climbs back out", "/Users/me/proj/../other/a.ts"],
  ])("refuses %s", (_case, token) => {
    expect(pathWithinCwd(token, CWD)).toBeNull();
  });

  it.each([
    ["the cwd itself", "/Users/me/proj"],
    ["the cwd with a trailing slash", "/Users/me/proj/"],
    ["a path that cancels out", "src/.."],
  ])("refuses %s — there is no file to open", (_case, token) => {
    expect(pathWithinCwd(token, CWD)).toBeNull();
  });

  it("refuses everything when the session has not reported a cwd yet", () => {
    expect(pathWithinCwd("src/main.ts", null)).toBeNull();
    expect(pathWithinCwd("src/main.ts", "")).toBeNull();
  });

  // A Windows cwd arrives with backslashes; a clicked token arrives `/`-separated (#3236).
  describe("a Windows cwd", () => {
    const WIN = "C:\\Users\\me\\proj";

    it("resolves a relative token against it", () => {
      expect(pathWithinCwd("src/main.ts", WIN)).toBe("src/main.ts");
    });

    it("accepts an absolute path whose casing differs, as the filesystem would", () => {
      expect(pathWithinCwd("c:/users/ME/proj/src/main.ts", WIN)).toBe("src/main.ts");
    });

    it("still refuses a sibling directory", () => {
      expect(pathWithinCwd("C:/Users/me/projector/a.ts", WIN)).toBeNull();
    });
  });

  // Case folding is Windows-only on purpose: `/A/b` and `/a/b` are two directories on a
  // case-sensitive filesystem, and accepting either would open the wrong one.
  it("does not fold case under a POSIX cwd", () => {
    expect(pathWithinCwd("/users/me/proj/src/main.ts", CWD)).toBeNull();
  });
});

// #2260. The browser cannot expand `~`, so it cannot show such a path is inside the cwd. Treating
// it as cwd-relative sent `~/Downloads/x.md` to the pane, which the server refused once it
// expanded the tilde. A `~` path inside the cell now opens in a tab rather than the pane.
it("does not claim a home-relative path is inside the cwd", () => {
  expect(pathWithinCwd("~/Downloads/report.md", "/Users/me/proj")).toBeNull();
  expect(pathWithinCwd("~", "/Users/me/proj")).toBeNull();
});

describe("rebaseOutsideCwd", () => {
  const CWD = "/Users/me/proj";

  it.each([
    ["an absolute path elsewhere", "/tmp/report.md", { base: "/tmp", rel: "report.md" }],
    ["a file at the filesystem root", "/report.md", { base: "/", rel: "report.md" }],
    ["a home-relative path", "~/Downloads/report.md", { base: "~/Downloads", rel: "report.md" }],
    ["a relative path that climbs out", "../other/notes.ts", { base: "/Users/me/other", rel: "notes.ts" }],
    ["a climb past the filesystem root", "../../../../x.md", { base: "/", rel: "x.md" }],
    ["a sibling whose name starts like the cwd", "/Users/me/projector/a.md", { base: "/Users/me/projector", rel: "a.md" }],
    ["a dot segment in an absolute path", "/tmp/./a/../report.md", { base: "/tmp", rel: "report.md" }],
  ])("rebases %s onto its own directory", (_case, token, expected) => {
    expect(rebaseOutsideCwd(token, CWD)).toEqual(expected);
  });

  it.each([
    ["a relative path inside", "src/main.ts"],
    ["an absolute path inside", "/Users/me/proj/README.md"],
    ["a directory", "/tmp/"],
    ["the home directory itself", "~"],
  ])("leaves %s alone", (_case, token) => {
    expect(rebaseOutsideCwd(token, CWD)).toBeNull();
  });

  it("does nothing without a cwd", () => {
    expect(rebaseOutsideCwd("/tmp/report.md", null)).toBeNull();
  });

  it("climbs out of a Windows cwd with forward slashes", () => {
    expect(rebaseOutsideCwd("../x.md", "C:\\Users\\me\\proj")).toEqual({ base: "C:/Users/me", rel: "x.md" });
  });
});

// #3238 (CodeRabbit on #3264). The pane reads an absolute tab path as a file OUTSIDE its root, so a
// root file written absolute has to go relative — and a path written relative has to go as written,
// since folding it would read a `\` in a POSIX name as a separator and open another file.
describe("underRootAsWritten", () => {
  const CWD = "/Users/me/proj";

  it("puts a root file written absolute back relative to the root", () => {
    expect(underRootAsWritten("/Users/me/proj/src/a.ts", CWD)).toBe("src/a.ts");
    expect(underRootAsWritten("C:/work/app/src/a.ts", "C:\\work\\app")).toBe("src/a.ts");
    expect(underRootAsWritten("C:\\work\\app\\src\\a.ts", "C:\\work\\app")).toBe("src/a.ts");
  });

  it("leaves a path written relative exactly as written, backslash included", () => {
    expect(underRootAsWritten("src/lib\\a.ts", CWD)).toBe("src/lib\\a.ts");
    expect(underRootAsWritten("docs/a.md", CWD)).toBe("docs/a.md");
    expect(underRootAsWritten("./docs/a.md", CWD)).toBe("./docs/a.md");
  });

  // Not this function's question: an absolute path outside the root, or a home-relative one, is what
  // the caller already decided was outside, and stays whole.
  it("leaves an absolute path outside the root, and a home-relative one, as written", () => {
    expect(underRootAsWritten("/elsewhere/report.md", CWD)).toBe("/elsewhere/report.md");
    expect(underRootAsWritten("~/notes/a.md", CWD)).toBe("~/notes/a.md");
    expect(underRootAsWritten("/Users/me/proj/src/a.ts", null)).toBe("/Users/me/proj/src/a.ts");
  });
});

// On a POSIX root `~\.\a.md` is ONE file under the root, but folding its `\` made it `~/a.md`, which
// the server reads from the home directory and cannot tell from a real home path (#4092).
describe("a POSIX name under the root that starts with ~\\", () => {
  const CWD = "/proj";
  const SPELLINGS = ["~\\a.md", "~\\.\\a.md", "~\\\\a.md", "~\\d\\..\\a.md", "~\\"];
  // The same entry, reached through `/`-separated `.` and `..` that resolve away around the name.
  const reached = (name: string): string[] => [name, `./${name}`, `d/../${name}`, `${CWD}/${name}`, `${CWD}/./${name}`, `${CWD}/d/../${name}`];

  it.each(SPELLINGS)("keeps %s under the root, as written, however it is reached", (name) => {
    reached(name).forEach((token) => {
      expect(pathWithinCwd(token, CWD), token).toBe(name);
      expect(rebaseOutsideCwd(token, CWD), token).toBeNull();
    });
    expect(underRootAsWritten(`${CWD}/${name}`, CWD)).toBe(name);
    expect(underRootAsWritten(`${CWD}/./${name}`, CWD)).toBe(name);
  });

  it("keeps a ~\\ folder deeper under the root as one name", () => {
    expect(pathWithinCwd("src/~\\x/a.md", CWD)).toBe("src/~\\x/a.md");
  });

  it("keeps the name when the root itself is spelled with a dot before it", () => {
    expect(rebaseOutsideCwd(`/.${CWD}/~\\.\\a.md`, CWD)).toEqual({ base: `${CWD}`, rel: "~\\.\\a.md" });
  });

  // A `\` in the cell's own directory is part of its name too, and must not fold the root out of reach.
  it("keeps the name under a POSIX root that holds a backslash", () => {
    expect(pathWithinCwd("/pro\\j/~\\.\\a.md", "/pro\\j")).toBe("~\\.\\a.md");
    expect(pathWithinCwd("./~\\.\\a.md", "/pro\\j")).toBe("~\\.\\a.md");
    expect(rebaseOutsideCwd("/pro\\j/~\\.\\a.md", "/pro\\j")).toBeNull();
  });

  it("keeps a ~\\ name in a path outside the root, or under home", () => {
    expect(rebaseOutsideCwd("/other/~\\x/a.md", CWD)).toEqual({ base: "/other/~\\x", rel: "a.md" });
    expect(rebaseOutsideCwd("~/docs/~\\x/a.md", CWD)).toEqual({ base: "~/docs/~\\x", rel: "a.md" });
  });

  it("still reads a `~/` path as the home directory's, and keeps any other `\\` as part of a name", () => {
    expect(pathWithinCwd("~/a.md", CWD)).toBeNull();
    expect(rebaseOutsideCwd("~/a.md", CWD)).toEqual({ base: "~/", rel: "a.md" });
    expect(pathWithinCwd("src\\~\\a.md", CWD)).toBe("src\\~\\a.md");
  });

  // The cell's own directory can hold a `~\` name as well, with nothing in the token to say so.
  it.each([
    ["/proj/~\\x/sub", "../a.md", { base: "/proj/~\\x", rel: "a.md" }],
    ["/proj/~\\x", "../a.md", { base: "/proj", rel: "a.md" }],
    ["/proj/~\\x", "/proj/~/x/a.md", { base: "/proj/~/x", rel: "a.md" }],
  ])("under %s, %s is the file it names", (cwd, token, rebased) => {
    expect(pathWithinCwd(token, cwd)).toBeNull();
    expect(rebaseOutsideCwd(token, cwd)).toEqual(rebased);
  });

  it("folds on a UNC share, where `\\` separates", () => {
    expect(pathWithinCwd("~\\docs/a.md", "\\\\server\\share\\project")).toBeNull();
    expect(rebaseOutsideCwd("~\\docs/a.md", "\\\\server\\share\\project")).toEqual({ base: "~/docs", rel: "a.md" });
    expect(pathWithinCwd("\\\\server\\share\\project\\src\\a.md", "\\\\server\\share\\project")).toBe("src/a.md");
  });

  it("reads a ~\\ name followed by `..` as the root itself, not as a `~` entry", () => {
    expect(pathWithinCwd(`${CWD}/~\\a.md/..`, CWD)).toBeNull();
    expect(rebaseOutsideCwd(`${CWD}/~\\a.md/..`, CWD)).toEqual(rebaseOutsideCwd(CWD, CWD));
  });

  it("folds ~\\ on a Windows root, where `\\` separates", () => {
    expect(pathWithinCwd("~\\a.md", "C:\\work\\app")).toBeNull();
    expect(rebaseOutsideCwd("~\\.\\a.md", "C:\\work\\app")).toEqual({ base: "~/", rel: "a.md" });
  });

  // Generated: whatever follows the `~\`, and however it is reached, the name comes back exactly.
  it("keeps every generated ~\\ name exactly, never folded", () => {
    const tails = ["a.md", ".", "..", "", "\\", "d", "~", "x\\..\\y"];
    const names = tails.flatMap((first) => tails.map((second) => `~\\${first}\\${second}.md`));
    names.forEach((name) => {
      reached(name).forEach((token) => {
        expect(pathWithinCwd(token, CWD), token).toBe(name);
        expect(rebaseOutsideCwd(token, CWD), token).toBeNull();
      });
    });
  });
});

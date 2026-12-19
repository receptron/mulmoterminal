// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { makeTempDir } from "../../support/tempDir.js";
import fs, { writeFileSync, mkdirSync, rmSync, symlinkSync, realpathSync } from "node:fs";
import path from "node:path";
import {
  containedPath,
  realContainedWithin,
  resolveBase,
  namedBase,
  expandTilde,
  authorizedServingBase,
  resolveContained,
  containForWatching,
  rootContaining,
  namesAWindowsDevice,
  symlinkEscapeOf,
} from "../../../server/files/pathContainment";

const tmp = () => makeTempDir("mt-files-");

describe("containedPath (write/read containment)", () => {
  const base = "/proj/root";
  it("resolves a relative path within the base", () => {
    expect(containedPath(base, "docs/a.md")).toBe(path.resolve(base, "docs/a.md"));
    expect(containedPath(base, "")).toBe(path.resolve(base)); // the root itself
  });
  it("rejects traversal and absolute escapes", () => {
    expect(containedPath(base, "../secret")).toBeNull();
    expect(containedPath(base, "docs/../../etc/passwd")).toBeNull();
    expect(containedPath(base, "/etc/passwd")).toBeNull();
  });
  it("does not treat a sibling with the same prefix as contained", () => {
    expect(containedPath("/proj/root", "../root-evil/x")).toBeNull();
  });
  it("accepts an absolute path that lies inside the base", () => {
    expect(containedPath(base, "/proj/root/docs/a.md")).toBe(path.resolve(base, "docs/a.md"));
  });
});

describe("authorizedServingBase", () => {
  const root = "/proj/root";
  const sessions = ["/home/me/repo-a", "/home/me/repo-b"];
  it("returns the workspace root when no cwd is given", () => {
    expect(authorizedServingBase(null, root, sessions)).toBe(path.resolve(root));
    expect(authorizedServingBase("", root, sessions)).toBe(path.resolve(root));
  });
  it("allows the root and any live session cwd", () => {
    expect(authorizedServingBase(root, root, sessions)).toBe(path.resolve(root));
    expect(authorizedServingBase("/home/me/repo-b", root, sessions)).toBe(path.resolve("/home/me/repo-b"));
  });
  it("normalizes before comparing (trailing slash / non-canonical)", () => {
    expect(authorizedServingBase("/home/me/repo-a/", root, sessions)).toBe(path.resolve("/home/me/repo-a"));
    expect(authorizedServingBase("/home/me/repo-a/../repo-a", root, sessions)).toBe(path.resolve("/home/me/repo-a"));
  });
  // The browser sends the cwd back as a query param, so its casing is whatever the URL
  // carried. On Windows that still names one directory, so it is authorized — and served
  // from the spelling that was ASKED for, not the one the session recorded. On POSIX it
  // names a different directory and is refused.
  it("matches a session cwd by the platform's own casing rule", () => {
    const shouted = "/home/me/REPO-A";
    expect(authorizedServingBase(shouted, root, sessions)).toBe(process.platform === "win32" ? path.resolve(shouted) : null);
  });

  it("rejects a cwd that is neither the root nor a live session dir", () => {
    expect(authorizedServingBase("/etc", root, sessions)).toBeNull();
    expect(authorizedServingBase("/home/me", root, sessions)).toBeNull(); // a parent of a session dir is not itself authorized
    expect(authorizedServingBase("/home/me/repo-a", root, [])).toBeNull(); // no live sessions
  });
});

describe("expandTilde", () => {
  const home = "/home/user";
  it("expands a bare tilde and a leading ~/ (and ~\\)", () => {
    expect(expandTilde("~", home)).toBe(home);
    expect(expandTilde("~/a/b.gif", home)).toBe(path.join(home, "a/b.gif"));
    expect(expandTilde("~\\a\\b.gif", home)).toBe(path.join(home, "a\\b.gif"));
  });
  it("leaves ~user and non-leading / non-tilde paths untouched", () => {
    expect(expandTilde("~bob/x", home)).toBe("~bob/x");
    expect(expandTilde("a/~/b", home)).toBe("a/~/b");
    expect(expandTilde("/abs/x.png", home)).toBe("/abs/x.png");
    expect(expandTilde("rel/x.png", home)).toBe("rel/x.png");
  });
});

// The gate both file entry points share. It exists because they had it written out
// separately and drifted: the raw route expanded `~`, the browse routes did not, so a
// clicked `~/proj/a.ts` was served by one and refused by the other (#808).
describe("resolveContained (the shared gate)", () => {
  const HOME = "/home/user";

  it("expands a leading tilde before containing it", () => {
    const root = realpathSync(tmp());
    writeFileSync(path.join(root, "a.ts"), "x");
    expect(resolveContained(root, `~/a.ts`, root)).toBe(path.join(root, "a.ts"));
    rmSync(root, { recursive: true, force: true });
  });

  it("accepts a project-relative and an absolute path inside the base", () => {
    const root = realpathSync(tmp());
    writeFileSync(path.join(root, "a.ts"), "x");
    expect(resolveContained(root, "a.ts", HOME)).toBe(path.join(root, "a.ts"));
    expect(resolveContained(root, path.join(root, "a.ts"), HOME)).toBe(path.join(root, "a.ts"));
    rmSync(root, { recursive: true, force: true });
  });

  it("still refuses an escape — the expansion must not become a way out", () => {
    const root = realpathSync(tmp());
    expect(resolveContained(root, "../secret", HOME)).toBeNull();
    expect(resolveContained(root, "/etc/passwd", HOME)).toBeNull();
    // A tilde path that expands OUTSIDE the base is exactly the case the expansion adds.
    expect(resolveContained(root, "~/elsewhere.ts", HOME)).toBeNull();
    rmSync(root, { recursive: true, force: true });
  });

  it("still refuses a symlink that leaves the base", () => {
    const root = realpathSync(tmp());
    const outside = realpathSync(tmp());
    writeFileSync(path.join(outside, "secret.txt"), "s");
    symlinkSync(outside, path.join(root, "link"));
    expect(resolveContained(root, "link/secret.txt", HOME)).toBeNull();
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });
});

describe("realContainedWithin (symlink-safe containment)", () => {
  it("accepts a real path inside the project (existing and new)", () => {
    const root = realpathSync(tmp());
    mkdirSync(path.join(root, "docs"));
    writeFileSync(path.join(root, "docs", "a.md"), "x");
    expect(realContainedWithin(root, path.join(root, "docs", "a.md"))).toBe(path.join(root, "docs", "a.md")); // existing
    expect(realContainedWithin(root, path.join(root, "docs", "new.md"))).toBe(path.join(root, "docs", "new.md")); // not-yet-created write target
    rmSync(root, { recursive: true, force: true });
  });
  it("rejects a symlink inside the project that points outside it (read AND write escape)", () => {
    const root = realpathSync(tmp());
    const outside = realpathSync(tmp());
    writeFileSync(path.join(outside, "secret.txt"), "s");
    symlinkSync(outside, path.join(root, "link")); // link -> outside dir
    // lexical containment passes (no `..`), but the real path escapes:
    expect(containedPath(root, "link/secret.txt")).not.toBeNull();
    expect(realContainedWithin(root, path.join(root, "link", "secret.txt"))).toBeNull(); // read escape blocked
    expect(realContainedWithin(root, path.join(root, "link", "new.txt"))).toBeNull(); // write escape blocked
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });
});

// What the platform's own realpath answers for `p`, or null where it cannot resolve it.
const kernelRealpath = (p: string): string | null => {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return null;
  }
};

// #3303. A link whose target does not exist yet reads as absent to `existsSync`, so it used to be
// taken for a file not yet created — and a write through it created the file where it points.
describe("realContainedWithin follows a dangling link to where it points", () => {
  const layout = () => {
    const root = realpathSync(tmp());
    const outside = realpathSync(tmp());
    mkdirSync(path.join(root, "docs"));
    const cleanup = () => [root, outside].forEach((dir) => rmSync(dir, { recursive: true, force: true }));
    return { root, outside, cleanup };
  };

  it("refuses a dangling link to a file outside, by absolute and by relative target", () => {
    const { root, outside, cleanup } = layout();
    symlinkSync(path.join(outside, "planted.txt"), path.join(root, "absolute.txt"));
    symlinkSync(path.relative(path.join(root, "docs"), path.join(outside, "planted.txt")), path.join(root, "docs", "relative.txt"));
    expect(realContainedWithin(root, path.join(root, "absolute.txt"))).toBeNull();
    expect(realContainedWithin(root, path.join(root, "docs", "relative.txt"))).toBeNull();
    cleanup();
  });

  it("reads a relative target from the folder the link really is in, not the one it was reached by", () => {
    const { root, cleanup } = layout();
    mkdirSync(path.join(root, "a", "b"), { recursive: true });
    symlinkSync(root, path.join(root, "a", "b", "back")); // a/b/back is the root itself
    symlinkSync(path.join("..", "outside-of-root.txt"), path.join(root, "d"));
    // Spelled `a/b/back/d`, the `..` would land in a/b; the link is really in the root, so it leads out.
    expect(realContainedWithin(root, path.join(root, "a", "b", "back", "d"))).toBeNull();
    cleanup();
  });

  it("follows a link inside the target before a later `..` applies, as the OS does", () => {
    const { root, outside, cleanup } = layout();
    mkdirSync(path.join(outside, "sub"));
    writeFileSync(path.join(root, "new.txt"), "inside");
    symlinkSync(path.join(outside, "sub"), path.join(root, "hop"));
    symlinkSync(["hop", "..", "new.txt"].join(path.sep), path.join(root, "notes")); // not path.join, which would cancel `hop/..`
    // POSIX follows `hop` before the `..`, so the link points at outside/new.txt and dangles; Windows
    // cancels `hop/..` first and reaches root/new.txt. The platform's realpath is the answer either way.
    const notes = path.join(root, "notes");
    expect(realContainedWithin(root, notes)).toBe(kernelRealpath(notes));
    cleanup();
  });

  it("refuses a target that goes on past a file, where the OS stops with ENOTDIR", () => {
    const { root, cleanup } = layout();
    writeFileSync(path.join(root, "docs", "file.txt"), "x");
    symlinkSync(["docs", "file.txt", "..", "elsewhere.md"].join(path.sep), path.join(root, "past-file"));
    symlinkSync(["docs", "file.txt", ""].join(path.sep), path.join(root, "file-as-folder"));
    expect(realContainedWithin(root, path.join(root, "past-file"))).toBeNull();
    // A trailing separator after a file: Linux refuses it (ENOTDIR) and macOS resolves it to the file.
    // Whatever the platform's own realpath says is the answer.
    const asFolder = path.join(root, "file-as-folder");
    expect(realContainedWithin(root, asFolder)).toBe(kernelRealpath(asFolder));
    cleanup();
  });

  it("refuses a target that goes on past a missing component, where the OS stops with ENOENT", () => {
    const { root, cleanup } = layout();
    writeFileSync(path.join(root, "victim.txt"), "keep");
    mkdirSync(path.join(root, "sub"));
    symlinkSync(["missing", "..", "victim.txt"].join(path.sep), path.join(root, "through-missing"));
    symlinkSync(["docs", "later", ""].join(path.sep), path.join(root, "missing-as-folder"));
    symlinkSync(["docs", "later", "."].join(path.sep), path.join(root, "missing-dot"));
    symlinkSync(["sub", "..", "docs", "later.md"].join(path.sep), path.join(root, "through-sub"));
    ["through-missing", "missing-as-folder", "missing-dot"].forEach((name) => {
      const link = path.join(root, name);
      // POSIX refuses all three; Windows cancels `missing/..` on paper and resolves the first.
      expect(realContainedWithin(root, link)).toBe(kernelRealpath(link));
    });
    // `sub` exists, so the walk goes on through it and lands where the link points.
    expect(realContainedWithin(root, path.join(root, "through-sub"), "linux")).toBe(path.join(root, "docs", "later.md"));
    cleanup();
  });

  it("refuses a path under a dangling link to a folder outside", () => {
    const { root, outside, cleanup } = layout();
    symlinkSync(path.join(outside, "not-yet"), path.join(root, "dir"));
    expect(realContainedWithin(root, path.join(root, "dir"))).toBeNull();
    expect(realContainedWithin(root, path.join(root, "dir", "new.txt"))).toBeNull();
    cleanup();
  });

  it("refuses a chain whose last link leads out, and a cycle", () => {
    const { root, outside, cleanup } = layout();
    symlinkSync(path.join(outside, "planted.txt"), path.join(root, "last"));
    symlinkSync(path.join(root, "last"), path.join(root, "first"));
    symlinkSync(path.join(root, "loop-b"), path.join(root, "loop-a"));
    symlinkSync(path.join(root, "loop-a"), path.join(root, "loop-b"));
    expect(realContainedWithin(root, path.join(root, "first"))).toBeNull();
    expect(realContainedWithin(root, path.join(root, "loop-a"))).toBeNull();
    expect(realContainedWithin(root, path.join(root, "loop-a", "new.txt"))).toBeNull();
    cleanup();
  });

  it.skipIf(process.platform === "win32")("accepts a dangling link that stays inside, as the file it would create", () => {
    const { root, cleanup } = layout();
    symlinkSync(path.join(root, "docs", "later.md"), path.join(root, "alias.md"));
    symlinkSync(path.join(root, "docs", "later"), path.join(root, "alias-dir"));
    expect(realContainedWithin(root, path.join(root, "alias.md"))).toBe(path.join(root, "docs", "later.md"));
    expect(realContainedWithin(root, path.join(root, "alias-dir", "new.md"))).toBe(path.join(root, "docs", "later", "new.md"));
    cleanup();
  });

  // Windows reads a relative target's `..` on paper and has target forms of its own; the walk is not
  // trusted to match it, so there a dangling link is refused even when it would stay inside.
  it("refuses every dangling link on Windows, one that stays inside included", () => {
    const { root, cleanup } = layout();
    symlinkSync(path.join(root, "docs", "later.md"), path.join(root, "alias.md"));
    writeFileSync(path.join(root, "docs", "there.md"), "x");
    symlinkSync(path.join(root, "docs", "there.md"), path.join(root, "resolves.md"));
    expect(realContainedWithin(root, path.join(root, "alias.md"), "win32")).toBeNull();
    expect(realContainedWithin(root, path.join(root, "docs", "new.md"), "win32")).toBe(path.join(root, "docs", "new.md"));
    expect(realContainedWithin(root, path.join(root, "resolves.md"), "win32")).toBe(path.join(root, "docs", "there.md"));
    cleanup();
  });

  // Node reports a junction as a symbolic link; a dangling one to a folder outside must be refused.
  it.runIf(process.platform === "win32")("refuses a path under a dangling junction to a folder outside", () => {
    const { root, outside, cleanup } = layout();
    symlinkSync(path.join(outside, "not-yet"), path.join(root, "junction"), "junction");
    expect(realContainedWithin(root, path.join(root, "junction"))).toBeNull();
    expect(realContainedWithin(root, path.join(root, "junction", "new.txt"))).toBeNull();
    cleanup();
  });

  it("refuses, rather than throws, when the link changes while it is being read", () => {
    const { root, outside, cleanup } = layout();
    symlinkSync(path.join(outside, "planted.txt"), path.join(root, "notes.txt"));
    const readlink = vi.spyOn(fs, "readlinkSync").mockImplementation(() => {
      throw Object.assign(new Error("gone"), { code: "ENOENT" });
    });
    try {
      expect(realContainedWithin(root, path.join(root, "notes.txt"))).toBeNull();
    } finally {
      readlink.mockRestore();
      cleanup();
    }
  });

  it("says which refusal it was: a dangling link out is a symlink escape", () => {
    const { root, outside, cleanup } = layout();
    symlinkSync(path.join(outside, "planted.txt"), path.join(root, "notes.txt"));
    expect(resolveContained(root, "notes.txt", "/home/user")).toBeNull();
    expect(symlinkEscapeOf(root, "notes.txt", "/home/user")).toBe(path.join(root, "notes.txt"));
    cleanup();
  });
});

// #3301. The one refusal the pane treats differently, so it must be told apart from every other.
describe("symlinkEscapeOf", () => {
  const HOME = "/home/user";
  const layout = () => {
    const root = realpathSync(tmp());
    const outside = realpathSync(tmp());
    writeFileSync(path.join(outside, "clip.mp4"), "v");
    mkdirSync(path.join(root, "data"));
    writeFileSync(path.join(root, "data", "inside.mp4"), "v");
    symlinkSync(outside, path.join(root, "data", "media"));
    symlinkSync(path.join(root, "data"), path.join(root, "inner"));
    return { root, cleanup: () => [root, outside].forEach((dir) => rmSync(dir, { recursive: true, force: true })) };
  };

  it("names the file behind a link that leads out, by its path through the link, whether or not it exists", () => {
    const { root, cleanup } = layout();
    expect(symlinkEscapeOf(root, "data/media/clip.mp4", HOME)).toBe(path.join(root, "data/media/clip.mp4"));
    expect(symlinkEscapeOf(root, "data/media/missing.mp4", HOME)).toBe(path.join(root, "data/media/missing.mp4"));
    expect(symlinkEscapeOf(root, "data/media", HOME)).toBe(path.join(root, "data/media"));
    cleanup();
  });

  it("is null for what resolveContained accepts, including a link that stays inside", () => {
    const { root, cleanup } = layout();
    ["data/inside.mp4", "inner/inside.mp4", "data/new.mp4", ""].forEach((rel) => {
      expect(resolveContained(root, rel, HOME)).not.toBeNull();
      expect(symlinkEscapeOf(root, rel, HOME)).toBeNull();
    });
    cleanup();
  });

  it("is null for an escape by spelling: a climb, an absolute path, a tilde out, a device name", () => {
    const { root, cleanup } = layout();
    ["../secret", "data/../../secret", "/etc/passwd", "~/elsewhere.mp4"].forEach((rel) => {
      expect(symlinkEscapeOf(root, rel, HOME)).toBeNull();
    });
    expect(symlinkEscapeOf(root, "NUL", HOME, "win32")).toBeNull();
    cleanup();
  });
});

// #2578. For a request that changes files, a named folder that is gone is refused, not replaced.
describe("namedBase", () => {
  it("is the named folder when it exists, and the default when none is named", () => {
    const dir = realpathSync(makeTempDir("mt-named-base-"));
    expect(namedBase(dir, "/default", "/home")).toBe(dir);
    expect(namedBase(null, "/default", "/home")).toBe("/default");
    expect(namedBase("", "/default", "/home")).toBe("/default");
    rmSync(dir, { recursive: true, force: true });
  });

  it.each([["/no/such/folder"], ["relative/path"]])("is null for a named folder that is not there (%s)", (cwd) => {
    expect(namedBase(cwd, "/default", "/home")).toBeNull();
  });

  it("is the default when the default itself is what was named", () => {
    const dir = realpathSync(makeTempDir("mt-named-base-"));
    expect(namedBase(dir, dir, "/home")).toBe(dir);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("resolveBase", () => {
  it("uses an absolute existing dir, else the default", () => {
    const dir = tmp();
    expect(resolveBase(dir, "/default", "/home")).toBe(dir);
    expect(resolveBase("relative/x", "/default", "/home")).toBe("/default");
    expect(resolveBase(null, "/default", "/home")).toBe("/default");
    expect(resolveBase(path.join(dir, "missing"), "/default", "/home")).toBe("/default");
    rmSync(dir, { recursive: true, force: true });
  });

  // #2260: a clicked `~/Downloads/x.md` outside the cell arrives with `~/Downloads` as its base;
  // without expanding it the base is not absolute and the default workspace is served instead.
  it("expands a leading ~ in the base", () => {
    const home = tmp();
    mkdirSync(path.join(home, "Downloads"));
    expect(resolveBase("~/Downloads", "/default", home)).toBe(path.join(home, "Downloads"));
    expect(resolveBase("~", "/default", home)).toBe(home);
    expect(resolveBase("~/missing", "/default", home)).toBe("/default");
    rmSync(home, { recursive: true, force: true });
  });
});

// Windows resolves the DOS device names in EVERY directory: `C:\\anything\\NUL` is the null
// device, not a missing file. Containment says yes — the path is inside the base — and the
// open lands on a device. NUL reads as empty (merely wrong); CON blocks until the console has
// input, which hangs the request that asked for it.
describe("namesAWindowsDevice", () => {
  it.each(["NUL", "CON", "PRN", "AUX", "COM1", "COM9", "LPT1", "LPT9", "COM\u00B9", "LPT\u00B3", "CONIN$", "conout$.txt"])("refuses %s on Windows", (name) => {
    expect(namesAWindowsDevice(name, "win32")).toBe(true);
  });

  // A colon opens an NTFS alternate data stream, and `NUL:` is the legacy device spelling —
  // neither stops the name in front of it being a device. Flagged by Codex on #821.
  it("refuses one behind a colon (alternate data stream / legacy device spelling)", () => {
    for (const name of ["NUL:$DATA", "CON:foo", "docs/NUL:x", "AUX:"]) {
      expect(namesAWindowsDevice(name, "win32"), name).toBe(true);
    }
  });

  it("refuses one whatever its case, extension, or trailing dots and spaces", () => {
    for (const name of ["nul", "Nul", "NUL.txt", "con.log", "NUL.", "NUL. ", "aux .txt"]) {
      expect(namesAWindowsDevice(name, "win32"), name).toBe(true);
    }
  });

  it("refuses one in ANY segment, with either separator", () => {
    expect(namesAWindowsDevice("docs/NUL/readme.md", "win32")).toBe(true);
    expect(namesAWindowsDevice("docs\\CON\\readme.md", "win32")).toBe(true);
  });

  it("allows ordinary names that merely start the same way", () => {
    for (const name of [
      "console.ts",
      "contact.md",
      "nullable.ts",
      "com10.txt",
      "auxiliary/notes.md",
      "printer.log",
      "COM\u2074",
      "CONIN",
      "conin$x",
      "COM0",
      "lpt0.log",
      "con\u0131n$",
    ]) {
      expect(namesAWindowsDevice(name, "win32"), name).toBe(false);
    }
  });

  // `con` is an ordinary filename on POSIX; refusing it there would break a real file.
  it("allows every one of them off Windows", () => {
    for (const name of ["NUL", "con/readme.md", "aux.txt"]) {
      expect(namesAWindowsDevice(name, "linux"), name).toBe(false);
    }
  });

  it("is refused by the shared gate, not just recognised", () => {
    const root = realpathSync(tmp());
    expect(resolveContained(root, "NUL", "/home/user", "win32")).toBeNull();
    expect(resolveContained(root, "docs/CON.txt", "/home/user", "win32")).toBeNull();
    rmSync(root, { recursive: true, force: true });
  });
});

// The gate for a path a BROWSER named in a pubsub channel it wants a watcher on (#2147). The
// roots are the workspace plus the live sessions' directories — the same set the raw file
// route serves from, for the same reason.
describe("containForWatching", () => {
  const home = "/home/user";

  it("accepts a path under one of the roots", () => {
    const workspace = makeTempDir("watch-ws-");
    const project = makeTempDir("watch-proj-");
    writeFileSync(path.join(project, "notes.md"), "x");
    expect(containForWatching([workspace, project], path.join(project, "notes.md"), home)).toBe(path.join(project, "notes.md"));
    rmSync(workspace, { recursive: true, force: true });
    rmSync(project, { recursive: true, force: true });
  });

  it("accepts a root-relative path", () => {
    const workspace = makeTempDir("watch-ws-");
    mkdirSync(path.join(workspace, "docs"));
    writeFileSync(path.join(workspace, "docs", "a.md"), "x");
    expect(containForWatching([workspace], "docs/a.md", home)).toBe(path.join(workspace, "docs", "a.md"));
    rmSync(workspace, { recursive: true, force: true });
  });

  it("refuses an absolute path under no root at all", () => {
    const workspace = makeTempDir("watch-ws-");
    const outside = makeTempDir("watch-out-");
    writeFileSync(path.join(outside, "secret.md"), "x");
    expect(containForWatching([workspace], path.join(outside, "secret.md"), home)).toBeNull();
    rmSync(workspace, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });

  it("refuses a climb out of every root", () => {
    const workspace = makeTempDir("watch-ws-");
    expect(containForWatching([workspace], "../escaped.md", home)).toBeNull();
    rmSync(workspace, { recursive: true, force: true });
  });

  // The one a lexical check passes: the path never leaves the root on paper, and the symlink
  // in the middle of it does. `resolveContained` follows it; the hand-rolled check this
  // replaced did not.
  it("refuses a climb THROUGH a symlink", () => {
    const workspace = makeTempDir("watch-ws-");
    const outside = makeTempDir("watch-out-");
    writeFileSync(path.join(outside, "secret.md"), "x");
    symlinkSync(realpathSync(outside), path.join(workspace, "link"));
    expect(containForWatching([workspace], "link/secret.md", home)).toBeNull();
    rmSync(workspace, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });

  it("refuses everything when there are no roots", () => {
    expect(containForWatching([], "a.md", home)).toBeNull();
  });
});

describe("rootContaining", () => {
  const home = "/home/user";

  it("names the root an absolute path is in, not the first root", () => {
    const workspace = makeTempDir("root-ws-");
    const project = makeTempDir("root-proj-");
    writeFileSync(path.join(project, "a.png"), "x");
    expect(rootContaining([workspace, project], path.join(project, "a.png"), home)).toBe(path.resolve(project));
    rmSync(workspace, { recursive: true, force: true });
    rmSync(project, { recursive: true, force: true });
  });

  it("is null for a path under no root, an empty root list, and a climb", () => {
    const workspace = makeTempDir("root-ws-");
    const outside = makeTempDir("root-out-");
    expect(rootContaining([workspace], path.join(outside, "a.png"), home)).toBeNull();
    expect(rootContaining([], path.join(outside, "a.png"), home)).toBeNull();
    // Joined by hand: path.join would normalise the `..` away and test nothing new.
    expect(rootContaining([workspace], [workspace, "..", path.basename(outside), "a.png"].join(path.sep), home)).toBeNull();
    rmSync(workspace, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });
});

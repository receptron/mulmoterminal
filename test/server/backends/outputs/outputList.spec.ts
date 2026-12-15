// @vitest-environment node
// Reading a project's output folders (#4052): top level only, regular files only, hidden names
// skipped, a per-folder read budget, and an unreadable folder costing only itself.
import { describe, it, expect } from "vitest";
import { mkdirSync, writeFileSync, utimesSync, symlinkSync } from "node:fs";
import path from "node:path";
import { MAX_ENTRIES_PER_DIR, listOutputs, realOutputDisk, type OutputDisk } from "../../../../server/backends/outputs/outputList";
import { makeTempDir } from "../../../support/tempDir";

const fakeDisk = (folders: Record<string, Record<string, number | null>>, asked: { max: number[] } = { max: [] }): OutputDisk => ({
  names: async (dir, max) => {
    asked.max.push(max);
    const entries = folders[dir];
    if (entries === undefined) throw new Error(`ENOENT ${dir}`);
    return Object.keys(entries).slice(0, max);
  },
  // Looked up with either separator: on Windows the listing joins `/o` and a name with a backslash.
  fileTime: async (absPath) => {
    const cut = Math.max(absPath.lastIndexOf("/"), absPath.lastIndexOf("\\"));
    const dir = absPath.slice(0, cut);
    const entries = folders[dir] ?? folders[dir.replaceAll("\\", "/")];
    return entries?.[absPath.slice(cut + 1)] ?? null;
  },
});

describe("listOutputs", () => {
  // The pane reads a backslash as a separator and `/~/` as home, so these would open as other files.
  it("leaves out a file the pane would open under another name", async () => {
    const disk = fakeDisk({ "/o": { "draft\\page.html": 2, "ok.mp4": 1 }, "/w/~/out": { "x.mp4": 3 } });
    expect((await listOutputs(["/o", "/w/~/out"], disk, false)).map((f) => f.path)).toEqual(["/o/ok.mp4"]);
  });

  it("keeps a Windows path, whose separator IS the backslash", async () => {
    const disk = fakeDisk({ "C:\\out": { "a.mp4": 1 } });
    disk.fileTime = async () => 1;
    expect((await listOutputs(["C:\\out"], disk, true)).map((f) => f.path)).toEqual(["C:\\out\\a.mp4"]);
  });

  it("merges every folder, newest first", async () => {
    const disk = fakeDisk({ "/o": { "a.mp4": 1, "c.mp4": 3 }, "/p": { "b.html": 2 } });
    expect(await listOutputs(["/o", "/p"], disk)).toEqual([
      { path: path.join("/o", "c.mp4"), mtimeMs: 3 },
      { path: path.join("/p", "b.html"), mtimeMs: 2 },
      { path: path.join("/o", "a.mp4"), mtimeMs: 1 },
    ]);
  });

  it("skips hidden names and entries that are not files", async () => {
    const disk = fakeDisk({ "/o": { ".DS_Store": 9, frames: null, "clip.mp4": 1 } });
    expect((await listOutputs(["/o"], disk)).map((f) => path.basename(f.path))).toEqual(["clip.mp4"]);
  });

  it("lets a folder that cannot be read cost only itself", async () => {
    const disk = fakeDisk({ "/o": { "clip.mp4": 1 } });
    expect((await listOutputs(["/gone", "/o"], disk)).map((f) => path.basename(f.path))).toEqual(["clip.mp4"]);
  });

  it("asks each folder for at most MAX_ENTRIES_PER_DIR names", async () => {
    const asked = { max: [] as number[] };
    await listOutputs(["/o", "/p"], fakeDisk({ "/o": {}, "/p": {} }, asked));
    expect(asked.max).toEqual([MAX_ENTRIES_PER_DIR, MAX_ENTRIES_PER_DIR]);
  });

  it("answers nothing for no folders", async () => {
    expect(await listOutputs([], fakeDisk({}))).toEqual([]);
  });

  it("reads a real folder: files at the top only, hidden names skipped", async () => {
    const out = path.join(makeTempDir("mt-outputs-"), "out");
    mkdirSync(path.join(out, "frames"), { recursive: true });
    writeFileSync(path.join(out, "old.mp4"), "x");
    writeFileSync(path.join(out, "new.html"), "x");
    writeFileSync(path.join(out, "frames", "0001.png"), "x");
    writeFileSync(path.join(out, ".hidden"), "x");
    utimesSync(path.join(out, "old.mp4"), new Date(1_000_000), new Date(1_000_000));
    utimesSync(path.join(out, "new.html"), new Date(2_000_000), new Date(2_000_000));
    expect((await listOutputs([out])).map((f) => path.basename(f.path))).toEqual(["new.html", "old.mp4"]);
  });

  // Creating a symbolic link needs a privilege a Windows runner does not have.
  it.skipIf(process.platform === "win32")("follows a link to a file, at the time of the file it leads to", async () => {
    const root = makeTempDir("mt-outputs-link-");
    const out = path.join(root, "out");
    mkdirSync(out);
    const target = path.join(root, "take.wav");
    writeFileSync(target, "x");
    utimesSync(target, new Date(1_500_000), new Date(1_500_000));
    symlinkSync(target, path.join(out, "take.wav"));
    expect(await listOutputs([out])).toEqual([{ path: path.join(out, "take.wav"), mtimeMs: 1_500_000 }]);
  });

  it("stops reading a real folder at the budget", async () => {
    const out = makeTempDir("mt-outputs-many-");
    Array.from({ length: MAX_ENTRIES_PER_DIR + 10 }, (_, i) => writeFileSync(path.join(out, `f${i}.png`), "x"));
    expect(await realOutputDisk.names(out, MAX_ENTRIES_PER_DIR)).toHaveLength(MAX_ENTRIES_PER_DIR);
  });

  it("answers null for a path that is not a regular file or is gone", async () => {
    const root = makeTempDir("mt-outputs-time-");
    expect(await realOutputDisk.fileTime(root)).toBeNull();
    expect(await realOutputDisk.fileTime(path.join(root, "missing"))).toBeNull();
  });
});

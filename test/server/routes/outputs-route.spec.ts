// @vitest-environment node
// The Outputs menu's listing route (#4052): it answers only for folders the directory named, and
// refuses a directory it cannot use rather than answering about the default workspace (#1151).
import { describe, it, expect } from "vitest";
import { mkdirSync, writeFileSync, utimesSync } from "node:fs";
import path from "node:path";
import express from "express";
import { routeCall } from "../../helpers/routeCall";
import { mountDirRoutes } from "../../../server/routes/dir-routes";
import { makeTempDir } from "../../support/tempDir";

const app = express();
app.use(express.json());
mountDirRoutes(app);
const call = routeCall(app);
const ask = (cwd: string) => call(`/api/outputs?${new URLSearchParams({ cwd })}`);

describe("GET /api/outputs", () => {
  it("lists the newest files in the declared folders, absolute and newest first", async () => {
    const dir = makeTempDir("mt-outputs-route-");
    mkdirSync(path.join(dir, "out"));
    writeFileSync(path.join(dir, "out", "a.mp4"), "x");
    writeFileSync(path.join(dir, "out", "b.html"), "x");
    utimesSync(path.join(dir, "out", "a.mp4"), new Date(1_000_000), new Date(1_000_000));
    utimesSync(path.join(dir, "out", "b.html"), new Date(2_000_000), new Date(2_000_000));
    writeFileSync(path.join(dir, ".mulmoterminal.json"), JSON.stringify({ outputs: ["out"] }));
    const res = await ask(dir);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      cwd: dir,
      declared: true,
      files: [
        { path: path.join(dir, "out", "b.html"), mtimeMs: 2_000_000 },
        { path: path.join(dir, "out", "a.mp4"), mtimeMs: 1_000_000 },
      ],
    });
  });

  it("says a folder is declared even before anything is in it", async () => {
    const dir = makeTempDir("mt-outputs-route-empty-");
    mkdirSync(path.join(dir, "out"));
    writeFileSync(path.join(dir, ".mulmoterminal.json"), JSON.stringify({ outputs: ["out"] }));
    expect((await ask(dir)).body).toEqual({ cwd: dir, declared: true, files: [] });
  });

  // A clean checkout names `out` before the first render creates it: the menu has to stay to ask again.
  it("declares a folder that does not exist yet, and lists it once it does", async () => {
    const dir = makeTempDir("mt-outputs-route-later-");
    writeFileSync(path.join(dir, ".mulmoterminal.json"), JSON.stringify({ outputs: ["out"] }));
    expect((await ask(dir)).body).toEqual({ cwd: dir, declared: true, files: [] });
    mkdirSync(path.join(dir, "out"));
    writeFileSync(path.join(dir, "out", "clip.mp4"), "x");
    expect((await ask(dir)).body.files).toEqual([{ path: path.join(dir, "out", "clip.mp4"), mtimeMs: expect.any(Number) }]);
  });

  it("offers nothing, and declares nothing, for a directory that named no folder", async () => {
    const dir = makeTempDir("mt-outputs-route-none-");
    writeFileSync(path.join(dir, "result.mp4"), "x");
    expect((await ask(dir)).body).toEqual({ cwd: dir, declared: false, files: [] });
  });

  it("refuses a directory that does not exist", async () => {
    const gone = path.join(makeTempDir("mt-outputs-route-gone-"), "deleted");
    const res = await ask(gone);
    expect(res.status).toBe(404);
    expect(res.body.files).toBeUndefined();
  });
});

// @vitest-environment node
import { describe, it, expect } from "vitest";
import { writeFileSync, rmSync } from "node:fs";
import path from "node:path";
import express from "express";
import { makeTempDir } from "../../support/tempDir.js";
import { routeCall } from "../../helpers/routeCall";
import { mountFilesBrowseRoutes, MAX_EDIT_BYTES } from "../../../server/files/files-browse";

describe("the text route's refusal of a file too large to edit", () => {
  // #4033. The 413 says whether the page route will draw the file, asking with the request's own root.
  it("tells the pane when a file too large to edit is a page the page route serves", async () => {
    const dir = makeTempDir("mt-files-");
    writeFileSync(path.join(dir, "big.html"), "x".repeat(MAX_EDIT_BYTES + 1));
    writeFileSync(path.join(dir, "big.md"), "x".repeat(MAX_EDIT_BYTES + 1));
    const asked: [string | null, string][] = [];
    const app = express();
    mountFilesBrowseRoutes(app, {
      defaultCwd: dir,
      backupRoot: path.join(dir, ".backups"),
      pageServable: (cwd, pathRel) => {
        asked.push([cwd, pathRel]);
        return pathRel.endsWith(".html");
      },
    });
    const text = async (file: string) => routeCall(app)(`/api/files/browse/text?cwd=${encodeURIComponent(dir)}&path=${file}`);

    expect((await text("big.html")).body).toEqual({ error: "file too large to edit", pageServable: true });
    expect((await text("big.md")).body).toEqual({ error: "file too large to edit" });
    expect(asked).toEqual([
      [dir, "big.html"],
      [dir, "big.md"],
    ]);
    rmSync(dir, { recursive: true, force: true });
  });
});

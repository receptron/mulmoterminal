// @vitest-environment node
import { describe, it, expect } from "vitest";
import { writeFileSync, rmSync } from "node:fs";
import path from "node:path";
import express from "express";
import { makeTempDir } from "../../support/tempDir.js";
import { routeCall } from "../../helpers/routeCall";
import { mountFilesBrowseRoutes } from "../../../server/files/files-browse";

// #4092. On POSIX `~\.\a.png` is one file beside the document; folded to `~/a.png`, the raw route
// would read it from home. This is the rendered document, so it pins what the route passes the rewrite.
describe("GET /api/files/browse/md — an image named ~\\…", () => {
  it.runIf(path.sep === "/")("points the raw route at the name as written", async () => {
    const dir = makeTempDir("mt-files-tilde-image-");
    writeFileSync(path.join(dir, "a.md"), "![a](~%5C.%5Ca.png)\n");
    const app = express();
    mountFilesBrowseRoutes(app, { defaultCwd: dir, backupRoot: path.join(dir, ".backups") });
    try {
      const res = await routeCall(app)(`/api/files/browse/md?cwd=${encodeURIComponent(dir)}&path=a.md`);
      expect(res.text).toContain(`src="/api/files/raw?cwd=${encodeURIComponent(dir)}&amp;path=${encodeURIComponent("~\\.\\a.png")}"`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

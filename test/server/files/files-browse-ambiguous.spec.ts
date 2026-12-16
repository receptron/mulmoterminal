// @vitest-environment node
//
// A root folder named `~` makes `~/a.md` mean two files: the project's and the home directory's.
// The browse read and write routes refuse such a request before touching either; the backup store,
// which touches neither, still banks the edit (#4078).
import { describe, it, expect } from "vitest";
import { makeTempDir } from "../../support/tempDir.js";
import { mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import { routeCall, jsonPost } from "../../helpers/routeCall";
import { mountFilesBrowseRoutes } from "../../../server/files/files-browse";
import { AMBIGUOUS_FIELD, AMBIGUOUS_STATUS } from "../../../common/ambiguousSpelling";

// Named so no real home directory can hold it: a refused write must not create it there.
const UNLIKELY = `mt-ambiguous-${process.pid}-${Date.now()}.md`;

async function withProject(entries: { tildeFolder: boolean }, run: (app: express.Express, dir: string) => Promise<void>) {
  const dir = makeTempDir("mt-files-ambiguous-");
  writeFileSync(path.join(dir, "a.md"), "project");
  if (entries.tildeFolder) {
    mkdirSync(path.join(dir, "~"));
    writeFileSync(path.join(dir, "~", UNLIKELY), "inside the project's ~");
  }
  const app = express();
  app.use(express.json());
  mountFilesBrowseRoutes(app, { defaultCwd: dir, backupRoot: path.join(dir, ".backups") });
  try {
    await run(app, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const get = (app: express.Express, url: string) => routeCall(app)(url);
const put = (app: express.Express, url: string, body: unknown) => routeCall(app)(url, { ...jsonPost(body), method: "PUT" });
const homeQuery = (dir: string) => `cwd=~&path=${UNLIKELY}&within=${encodeURIComponent(dir)}`;

describe("a ~ spelling the pane's root also has", () => {
  it.each(["text", "version", "list"])("is refused by GET %s, naming the folder", async (route) => {
    await withProject({ tildeFolder: true }, async (app, dir) => {
      const res = await get(app, `/api/files/browse/${route}?${homeQuery(dir)}`);
      expect(res.status).toBe(AMBIGUOUS_STATUS);
      expect(res.body[AMBIGUOUS_FIELD]).toBe("~");
    });
  });

  it("is refused by a write, which creates nothing in the home directory, while the edit can still be banked", async () => {
    await withProject({ tildeFolder: true }, async (app, dir) => {
      expect((await put(app, `/api/files/browse/write?${homeQuery(dir)}`, { text: "x", baseVersion: null })).status).toBe(AMBIGUOUS_STATUS);
      const banked = await put(app, `/api/files/browse/backup?${homeQuery(dir)}`, { text: "x" });
      expect(banked.status).toBe(200);
      expect(banked.body.stored).toBe(true);
      expect(existsSync(path.join(os.homedir(), UNLIKELY))).toBe(false);
      expect(readFileSync(path.join(dir, "~", UNLIKELY), "utf8")).toBe("inside the project's ~");
    });
  });

  it("is refused for a path under the root that starts with ~, which the server would read from home", async () => {
    await withProject({ tildeFolder: true }, async (app, dir) => {
      const underHome = encodeURIComponent(`~/${UNLIKELY}`);
      const res = await put(app, `/api/files/browse/write?cwd=${encodeURIComponent(dir)}&path=${underHome}`, {
        text: "x",
        baseVersion: null,
      });
      expect(res.status).toBe(AMBIGUOUS_STATUS);
      expect(existsSync(path.join(os.homedir(), UNLIKELY))).toBe(false);
    });
  });

  it("does not stop an ordinary file under the same root", async () => {
    await withProject({ tildeFolder: true }, async (app, dir) => {
      const res = await get(app, `/api/files/browse/text?cwd=${encodeURIComponent(dir)}&path=a.md`);
      expect(res.status).toBe(200);
    });
  });

  it("is not refused when the root has no such folder: the home file is looked for as before", async () => {
    await withProject({ tildeFolder: false }, async (app, dir) => {
      const res = await get(app, `/api/files/browse/text?${homeQuery(dir)}`);
      expect(res.status).toBe(404);
    });
  });

  it("checks the workspace the listing shows when the pane names a relative root", async () => {
    await withProject({ tildeFolder: true }, async (app) => {
      const res = await get(app, `/api/files/browse/text?cwd=~&path=${UNLIKELY}&within=relative%2Fdir`);
      expect(res.status).toBe(AMBIGUOUS_STATUS);
    });
  });

  it("is refused when the pane's root is gone, rather than checked against the default", async () => {
    await withProject({ tildeFolder: false }, async (app, dir) => {
      const res = await get(app, `/api/files/browse/text?cwd=~&path=${UNLIKELY}&within=${encodeURIComponent(path.join(dir, "gone"))}`);
      expect(res.status).toBe(AMBIGUOUS_STATUS);
    });
  });

  // A scratch HOME, so the deep directories exist and the read reaches the check.
  it("does not refuse a deep path whose folded spelling is longer than a name may be", async () => {
    const home = makeTempDir("mt-files-ambiguous-home-");
    const savedHome = process.env.HOME;
    const deep = path.join("x".repeat(130), "y".repeat(130));
    mkdirSync(path.join(home, deep), { recursive: true });
    writeFileSync(path.join(home, deep, "a.md"), "home");
    process.env.HOME = home;
    try {
      await withProject({ tildeFolder: false }, async (app, dir) => {
        const res = await get(app, `/api/files/browse/text?cwd=${encodeURIComponent("~/" + deep)}&path=a.md&within=${encodeURIComponent(dir)}`);
        expect(res.status).toBe(200);
      });
    } finally {
      process.env.HOME = savedHome;
      rmSync(home, { recursive: true, force: true });
    }
  });
});

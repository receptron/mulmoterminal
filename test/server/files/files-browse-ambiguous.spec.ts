// @vitest-environment node
//
// A root folder named `~` makes `~/a.md` mean two files: the project's and the home directory's.
// The browse read and write routes refuse such a request before touching either; the backup store,
// which touches neither, still banks the edit (#4078).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { makeTempDir } from "../../support/tempDir.js";
import { takeScratchHome, type ScratchHome } from "../../support/scratchHome.js";
import { mkdirSync, writeFileSync, rmSync, existsSync, readFileSync, symlinkSync, chmodSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import { routeCall, jsonPost } from "../../helpers/routeCall";
import { mountFilesBrowseRoutes } from "../../../server/files/files-browse";
import { AMBIGUOUS_FIELD, AMBIGUOUS_STATUS } from "../../../common/ambiguousSpelling";
import { backupEntriesFrom } from "../../../common/fileBackups";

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
  // A scratch home on every platform, so a broken guard writes nowhere real.
  let home: ScratchHome;
  beforeEach(() => {
    home = takeScratchHome("mt-files-ambiguous-home-");
  });
  afterEach(() => home.release());

  it("answers the refusal as 422 with the entry in ambiguousWith", async () => {
    await withProject({ tildeFolder: true }, async (app, dir) => {
      const res = await get(app, `/api/files/browse/text?${homeQuery(dir)}`);
      expect(res.status).toBe(422);
      expect(res.body.ambiguousWith).toBe("~");
    });
  });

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
      const entries = backupEntriesFrom((await get(app, `/api/files/browse/backups?${homeQuery(dir)}`)).body) ?? [];
      expect(entries.length).toBeGreaterThan(0);
      const restored = await get(app, `/api/files/browse/backup?${homeQuery(dir)}&id=${encodeURIComponent(entries[0]?.id ?? "")}`);
      expect(restored.body.text).toBe("x");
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

  it("does not refuse a deep path whose folded spelling is longer than a name may be", async () => {
    const deep = path.join("x".repeat(130), "y".repeat(130));
    mkdirSync(path.join(home.path, deep), { recursive: true });
    writeFileSync(path.join(home.path, deep, "a.md"), "home");
    await withProject({ tildeFolder: false }, async (app, dir) => {
      const res = await get(app, `/api/files/browse/text?cwd=${encodeURIComponent("~/" + deep)}&path=a.md&within=${encodeURIComponent(dir)}`);
      expect(res.status).toBe(200);
    });
  });

  it("checks the folder the pane names, not the server's default", async () => {
    await withProject({ tildeFolder: false }, async (app, dir) => {
      const pane = path.join(dir, "pane");
      mkdirSync(path.join(pane, "~"), { recursive: true });
      const res = await get(app, `/api/files/browse/text?cwd=~&path=${UNLIKELY}&within=${encodeURIComponent(pane)}`);
      expect(res.status).toBe(AMBIGUOUS_STATUS);
    });
  });

  const posixOnly = process.platform === "win32" ? it.skip : it;
  const canBeLockedOut = process.platform !== "win32" && process.getuid?.() !== 0;

  posixOnly("counts a dangling link spelled with a backslash as an entry", async () => {
    await withProject({ tildeFolder: false }, async (app, dir) => {
      symlinkSync(path.join(dir, "nowhere"), path.join(dir, "~\\a.md"));
      const res = await get(app, `/api/files/browse/text?cwd=~&path=a.md&within=${encodeURIComponent(dir)}`);
      expect(res.body[AMBIGUOUS_FIELD]).toBe("~\\a.md");
    });
  });

  (canBeLockedOut ? it : it.skip)("refuses when the root's entries cannot be looked up", async () => {
    await withProject({ tildeFolder: false }, async (app, dir) => {
      const pane = path.join(dir, "locked");
      mkdirSync(pane);
      chmodSync(pane, 0o000);
      try {
        const res = await get(app, `/api/files/browse/text?cwd=~&path=${UNLIKELY}&within=${encodeURIComponent(pane)}`);
        expect(res.status).toBe(AMBIGUOUS_STATUS);
      } finally {
        chmodSync(pane, 0o700);
      }
    });
  });
});

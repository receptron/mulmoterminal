// @vitest-environment node
import { describe, it, expect, beforeAll } from "vitest";
import express from "express";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { appRequest } from "../../../helpers/appRequest.js";
import { mountFilesRoutes } from "../../../../server/backends/files/files.js";
import { makeTempDir } from "../../../support/tempDir";
import { AMBIGUOUS_STATUS, ambiguousEntryOf } from "../../../../common/ambiguousSpelling.js";

// The raw route expands a leading `~` (and `~\`) to the home directory, so a path under the base
// that starts with one could also name an entry at the base: refused, as the browse routes refuse it
// (#4092). Refused before any file is read, so the home directory is never touched here.
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
let request: ReturnType<typeof appRequest>;

function servedFrom(setup: (ws: string) => void): ReturnType<typeof appRequest> {
  const ws = makeTempDir("mt-files-raw-ambiguous-");
  setup(ws);
  const app = express();
  mountFilesRoutes(app, { workspace: ws, sessionCwds: () => [] });
  return appRequest(app);
}

describe("GET /api/files/raw — a path the base could also mean", () => {
  beforeAll(() => {
    request = servedFrom((ws) => {
      mkdirSync(path.join(ws, "~"));
      writeFileSync(path.join(ws, "~", "a.png"), PNG);
      writeFileSync(path.join(ws, "plain.png"), PNG);
    });
  });

  it("refuses a ~/ path when the base has a ~ folder", async () => {
    const res = await request(`/api/files/raw?path=${encodeURIComponent("~/a.png")}`);
    expect(res.status).toBe(AMBIGUOUS_STATUS);
    expect(ambiguousEntryOf(await res.json())).toBe("~");
  });

  it("still serves an ordinary file", async () => {
    const res = await request("/api/files/raw?path=plain.png");
    expect(res.status).toBe(200);
  });

  // `\` is a separator on Windows, so no name there can hold one.
  it.runIf(path.sep === "/")("refuses a POSIX name starting ~\\ that exists at the base", async () => {
    const literal = servedFrom((ws) => writeFileSync(path.join(ws, "~\\.\\a.png"), PNG));
    const res = await literal(`/api/files/raw?path=${encodeURIComponent("~\\.\\a.png")}`);
    expect(res.status).toBe(AMBIGUOUS_STATUS);
    expect(ambiguousEntryOf(await res.json())).toBe("~\\.\\a.png");
  });
});

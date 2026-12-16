// @vitest-environment node
import { describe, it, expect, beforeAll } from "vitest";
import express from "express";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { appRequest } from "../../../helpers/appRequest.js";
import { mountFilesRoutes } from "../../../../server/backends/files/files.js";
import { makeTempDir } from "../../../support/tempDir";
import { AMBIGUOUS_STATUS, ambiguousEntryOf } from "../../../../common/ambiguousSpelling.js";
import { initProjectRoots, projectId } from "../../../../server/infra/fs/project-root.js";

// The raw route expands a leading `~` (and `~\`) to the home directory, so a path under the base
// that starts with one could also name an entry at the base: refused, as the browse routes refuse it
// (#4092). The check reads the base the request is served from, never the workspace by default.
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const UNLIKELY = "mt-4092-no-such-image.png";
const LITERAL = "~\\b.png";
// `\` is a separator on Windows, so no name there can hold one.
const backslashNames = path.sep === "/";

let request: ReturnType<typeof appRequest>;
let sessionDir: string;
let clashingSessionDir: string;
let projectDir: string;

const raw = (rel: string, scope = ""): Promise<Response> => request(`/api/files/raw?path=${encodeURIComponent(rel)}${scope}`);

beforeAll(() => {
  // The workspace has a `~` folder; the session does not; the project has a literal `~\b.png`.
  const ws = makeTempDir("mt-files-raw-ambiguous-");
  mkdirSync(path.join(ws, "~"));
  writeFileSync(path.join(ws, "~", "a.png"), PNG);
  writeFileSync(path.join(ws, "plain.png"), PNG);
  sessionDir = makeTempDir("mt-files-raw-ambiguous-session-");
  writeFileSync(path.join(sessionDir, "plain.png"), PNG);
  clashingSessionDir = makeTempDir("mt-files-raw-ambiguous-clash-");
  mkdirSync(path.join(clashingSessionDir, "~"));
  projectDir = makeTempDir("mt-files-raw-ambiguous-project-");
  if (backslashNames) writeFileSync(path.join(projectDir, LITERAL), PNG);
  initProjectRoots({ workspace: ws, knownProjects: () => [{ label: "project", path: projectDir }] });
  const app = express();
  mountFilesRoutes(app, { workspace: ws, sessionCwds: () => [sessionDir, clashingSessionDir] });
  request = appRequest(app);
});

describe("GET /api/files/raw — a path the serving base could also mean", () => {
  it("refuses a ~/ path when the base has a ~ folder", async () => {
    const res = await raw("~/a.png");
    expect(res.status).toBe(AMBIGUOUS_STATUS);
    expect(ambiguousEntryOf(await res.json())).toBe("~");
  });

  it("still serves an ordinary file", async () => {
    expect((await raw("plain.png")).status).toBe(200);
  });

  it("does not refuse a ~/ path for a session whose folder has no ~ entry, though the workspace has one", async () => {
    // Not ambiguous, so it reaches containment, which refuses a home path outside the session.
    const res = await raw(`~/${UNLIKELY}`, `&cwd=${encodeURIComponent(sessionDir)}`);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "path escapes the serving root" });
    expect((await raw("plain.png", `&cwd=${encodeURIComponent(sessionDir)}`)).status).toBe(200);
  });

  it("refuses a ~/ path for a session whose folder has a ~ entry", async () => {
    const res = await raw(`~/${UNLIKELY}`, `&cwd=${encodeURIComponent(clashingSessionDir)}`);
    expect(res.status).toBe(AMBIGUOUS_STATUS);
    expect(ambiguousEntryOf(await res.json())).toBe("~");
  });

  it.runIf(backslashNames)("refuses a POSIX name starting ~\\ that exists in the named project", async () => {
    const res = await raw(LITERAL, `&project=${projectId(projectDir)}`);
    expect(res.status).toBe(AMBIGUOUS_STATUS);
    expect(ambiguousEntryOf(await res.json())).toBe(LITERAL);
  });
});

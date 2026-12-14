// @vitest-environment node
//
// `/api/transcript/last-turn-files` answers the files the session's last reply names that exist,
// read from the agent's own log on this side: the client names only the session (#4033).
import { describe, it, expect, vi, afterAll } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import express from "express";
import { routeCall } from "../../helpers/routeCall";
import { takeScratchHome } from "../../support/scratchHome.js";

const scratchHome = takeScratchHome("mt-last-turn-files-");
const PROJECT = path.join(scratchHome.path, "project");
await fs.mkdir(path.join(PROJECT, "out"), { recursive: true });
await fs.writeFile(path.join(PROJECT, "out", "page.html"), "<p>hi</p>");
await fs.mkdir(path.join(PROJECT, "out", "dir.html"));

const turn = { reply: "" as string | null };
vi.mock("../../../server/session/session-reads.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sessionLastTurn: async () => ({ prompt: null, reply: turn.reply }),
}));

const { mountSessionRoutes } = await import("../../../server/routes/session-routes.js");
const app = express();
mountSessionRoutes(app, { freshenRosterTitle: () => {}, publishActivity: () => {}, agentOfSession: () => null });
const call = routeCall(app);
afterAll(() => scratchHome.release());

const SESSION = "3d0f1a52-8c41-4b77-9f0e-21336c0a9e7b";
const ask = () => call(`/api/transcript/last-turn-files?${new URLSearchParams({ session: SESSION, cwd: PROJECT })}`);

describe("the last reply's files", () => {
  it("answers the regular files the reply names, absolute, and drops the rest", async () => {
    turn.reply = "Saved [the page](out/page.html); see out/missing.html and out/dir.html, and https://example.com/a.html.";
    const res = await ask();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ files: [path.join(PROJECT, "out", "page.html")] });
  });

  it("answers no files when there is no reply", async () => {
    turn.reply = null;
    expect((await ask()).body).toEqual({ files: [] });
  });
});

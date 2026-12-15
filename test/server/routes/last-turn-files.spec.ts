// @vitest-environment node
//
// `/api/transcript/last-turn-files` answers the files the session's last reply names that exist,
// read from the agent's own log on this side (#4033). With no `?cwd=` the session's own directory is
// the base, and the reader is asked for that directory, the session and the agent the query names.
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import express from "express";
import { routeCall } from "../../helpers/routeCall";
import { takeScratchHome } from "../../support/scratchHome.js";

const SESSION = "3d0f1a52-8c41-4b77-9f0e-21336c0a9e7b";
const scratchHome = takeScratchHome("mt-last-turn-files-");
const REAL_CLAUDE_CWD = process.env.CLAUDE_CWD;
delete process.env.CLAUDE_CWD;
const PROJECT = path.join(scratchHome.path, "project");
await fs.mkdir(path.join(PROJECT, "out", "dir.html"), { recursive: true });
await fs.writeFile(path.join(PROJECT, "out", "page.html"), "<p>hi</p>");
await fs.mkdir(path.join(scratchHome.path, ".mulmoterminal"), { recursive: true });
await fs.writeFile(path.join(scratchHome.path, ".mulmoterminal", "dev-terminal-cwds.json"), `${SESSION} ${PROJECT}\n`);

const turn = { reply: "" as string | null };
const reads: unknown[][] = [];
vi.mock("../../../server/session/session-reads.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sessionLastTurn: async (...args: unknown[]) => (reads.push(args), { prompt: null, reply: turn.reply }),
}));

// The conversation a session id reads now: a session whose conversation moved reads its successor's.
const transcripts = new Map<string, string | null>();
vi.mock("../../../server/session/transcript/cleared-transcripts.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  transcriptIdOf: (id: string) => (transcripts.has(id) ? (transcripts.get(id) ?? null) : id),
}));

const { mountSessionRoutes } = await import("../../../server/routes/session-routes.js");
const app = express();
mountSessionRoutes(app, { freshenRosterTitle: () => {}, publishActivity: () => {}, agentOfSession: () => null });
const call = routeCall(app);
afterAll(() => {
  if (REAL_CLAUDE_CWD !== undefined) process.env.CLAUDE_CWD = REAL_CLAUDE_CWD;
  scratchHome.release();
});
beforeEach(() => {
  reads.length = 0;
  transcripts.clear();
});

const ask = (query: Record<string, string> = {}) => call(`/api/transcript/last-turn-files?${new URLSearchParams({ session: SESSION, ...query })}`);

describe("the last reply's files", () => {
  it("answers the regular files the reply names, absolute, from the session's own directory", async () => {
    turn.reply = "Saved [the page](out/page.html); see out/missing.html and out/dir.html, and https://example.com/a.html.";
    const res = await ask({ agent: "codex" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ files: [path.join(PROJECT, "out", "page.html")] });
    expect(reads).toEqual([[PROJECT, SESSION, "codex"]]);
  });

  it("reads an unnamed or unknown agent as claude", async () => {
    turn.reply = null;
    await ask();
    await ask({ agent: "shell" });
    expect(reads.map((args) => args[2])).toEqual(["claude", "claude"]);
  });

  it("reads the conversation the session has moved to", async () => {
    const SUCCESSOR = "9b2c7e10-4d3f-4a8e-b1c5-6f0a2d9e8c31";
    transcripts.set(SESSION, SUCCESSOR);
    turn.reply = "Saved out/page.html";
    expect((await ask()).body).toEqual({ files: [path.join(PROJECT, "out", "page.html")] });
    expect(reads).toEqual([[PROJECT, SUCCESSOR, "claude"]]);
  });

  it("reads nothing for a session whose conversation is gone", async () => {
    transcripts.set(SESSION, null);
    turn.reply = "Saved out/page.html";
    expect((await ask()).body).toEqual({ files: [] });
    expect(reads).toEqual([]);
  });

  it("answers no files when there is no reply", async () => {
    turn.reply = null;
    expect((await ask()).body).toEqual({ files: [] });
  });
});

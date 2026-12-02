// @vitest-environment node
//
// The muse branch of sessionLastTurn, against a real MUSE_HOME layout: one machine-wide index whose
// rows name each session's log, so the directory a request names has to be checked in the query.
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os, { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { EMPTY_TURN } from "../../../server/session/transcript/last-turn.js";

// The key-to-muse-id mapping is persisted under `~/.mulmoterminal`, so HOME is a temp dir, mocked
// before the registry is imported (it resolves its state directory at module load).
const stateHome = mkdtempSync(path.join(tmpdir(), "mt-muse-state-"));
vi.spyOn(os, "homedir").mockReturnValue(stateHome);
const { sessionLastTurn } = await import("../../../server/session/session-reads.js");
const { rememberMuseSession } = await import("../../../server/session/registry.js");

const HERE = "/work/project";
const ELSEWHERE = "/work/other";
const ID = "01a23868-26e4-7ee3-b12d-d7de41d7eb8a";

let home: string;
let priorHome: string | undefined;

const run = (event: Record<string, unknown>) => ({ payload_type: "runtime.session", payload: { kind: "run", run_id: "r1", event } });
const TURN = [run({ kind: "started", prompt: "q" }), run({ kind: "assistant_message_committed", text: "a" }), run({ kind: "terminal", terminal: "completed" })];

const writeSession = (cwd: string, id: string, records: readonly object[]): void => {
  const log = path.join(home, `${id}.jsonl`);
  writeFileSync(log, records.map((record) => JSON.stringify(record)).join("\n") + "\n");
  const db = new DatabaseSync(path.join(home, "session-index.db"));
  try {
    db.prepare("INSERT INTO sessions (session_id, workspace_root, session_log_path) VALUES (?, ?, ?)").run(id, cwd, log);
  } finally {
    db.close();
  }
};

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), "mt-muse-turn-"));
  priorHome = process.env.MUSE_HOME;
  process.env.MUSE_HOME = home;
  const db = new DatabaseSync(path.join(home, "session-index.db"));
  try {
    db.exec("CREATE TABLE sessions (session_id TEXT, workspace_root TEXT, session_log_path TEXT)");
  } finally {
    db.close();
  }
});

afterAll(() => rmSync(stateHome, { recursive: true, force: true }));

afterEach(() => {
  if (priorHome === undefined) delete process.env.MUSE_HOME;
  else process.env.MUSE_HOME = priorHome;
  rmSync(home, { recursive: true, force: true });
});

describe("sessionLastTurn for muse", () => {
  it("reads the last exchange from the log the index names for this directory", async () => {
    writeSession(HERE, ID, TURN);
    expect(await sessionLastTurn(HERE, ID, "muse")).toEqual({ prompt: "q", reply: "a" });
  });

  it("reads through the mapping from this server's session key to the id muse minted", async () => {
    const key = "11111111-2222-4333-8444-555555555555";
    writeSession(HERE, ID, TURN);
    await rememberMuseSession(key, ID, HERE);
    expect(await sessionLastTurn(HERE, key, "muse")).toEqual({ prompt: "q", reply: "a" });
  });

  it("does not read a session muse recorded under another directory", async () => {
    writeSession(ELSEWHERE, ID, TURN);
    expect(await sessionLastTurn(HERE, ID, "muse")).toEqual(EMPTY_TURN);
  });

  it("answers EMPTY_TURN for a session the index does not hold", async () => {
    expect(await sessionLastTurn(HERE, ID, "muse")).toEqual(EMPTY_TURN);
  });

  it("answers EMPTY_TURN when the index names a log that is not on disk", async () => {
    writeSession(HERE, ID, TURN);
    rmSync(path.join(home, `${ID}.jsonl`));
    expect(await sessionLastTurn(HERE, ID, "muse")).toEqual(EMPTY_TURN);
  });
});

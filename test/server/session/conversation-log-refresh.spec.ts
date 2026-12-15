// @vitest-environment node
// A conversation log's refresh re-reads the whole file, and the file can hold a session's older line
// (a guess its own hook later corrected) before the correction. The read streams and yields between
// lines, so a reader looking at the map while it runs must keep seeing the settled answer.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const SESSION = "bf488420-850f-4dcb-931c-727614d6eaf7";
const GUESS = "9c2f0f8e-1a4b-4c7d-8e5f-0a1b2c3d4e5f";
const CORRECTED = "1d3e5f70-2b4c-4d6e-9f80-a1b2c3d4e5f6";
const line = (conversationId: string) => ({ sessionId: SESSION, conversationId, cwd: "/work", startedAt: 1 });

// The agy log's lines, and a gate the refresh's read waits on between the guess and its correction.
const reader = vi.hoisted(() => ({ reads: 0, gate: Promise.resolve(), open: () => {} }));

let home: string;

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), "conversation-log-refresh-"));
  vi.resetModules();
  vi.doMock("node:os", async () => {
    const actual = await vi.importActual<typeof import("node:os")>("node:os");
    return { ...actual, default: { ...actual, homedir: () => home }, homedir: () => home };
  });
  vi.doMock("../../../server/infra/fs/jsonl-file.js", async () => {
    const actual = await vi.importActual<typeof import("../../../server/infra/fs/jsonl-file.js")>("../../../server/infra/fs/jsonl-file.js");
    return {
      ...actual,
      forEachJsonlRecord: async (file: string, onRecord: (parsed: unknown) => void) => {
        if (!file.endsWith("antigravity-conversations.jsonl")) return;
        reader.reads += 1;
        onRecord(line(GUESS));
        if (reader.reads > 1) await reader.gate;
        onRecord(line(CORRECTED));
      },
    };
  });
  reader.reads = 0;
  reader.gate = new Promise<void>((resolve) => {
    reader.open = resolve;
  });
});

afterEach(async () => {
  vi.doUnmock("node:os");
  vi.doUnmock("../../../server/infra/fs/jsonl-file.js");
  vi.resetModules();
  await rm(home, { recursive: true, force: true });
});

describe("refreshAgentConversations", () => {
  it("keeps the settled answer visible while a refresh is part-way through the log", async () => {
    const registry = await import("../../../server/session/registry.js");
    await registry.antigravityConversationsHydrated;
    expect(registry.antigravityConversations.get(SESSION)?.conversationId).toBe(CORRECTED);

    const refreshing = registry.refreshAgentConversations();
    await vi.waitFor(() => expect(reader.reads).toBe(2));
    expect(registry.antigravityConversations.get(SESSION)?.conversationId).toBe(CORRECTED);
    reader.open();
    await refreshing;
    expect(registry.antigravityConversations.get(SESSION)?.conversationId).toBe(CORRECTED);
  });
});

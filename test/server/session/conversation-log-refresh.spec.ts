// @vitest-environment node
// A conversation log's refresh re-reads the whole file, and the file can hold a session's older line
// (a guess its own hook later corrected) before the newer one. The read streams and yields between
// lines, so a reader looking at the map while it runs must keep seeing the settled answer; once the
// read completes, what another process appended must be published without
// overwriting a session this process recorded in the meantime.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const SESSION = "bf488420-850f-4dcb-931c-727614d6eaf7";
const GUESS = "9c2f0f8e-1a4b-4c7d-8e5f-0a1b2c3d4e5f";
const SETTLED = "1d3e5f70-2b4c-4d6e-9f80-a1b2c3d4e5f6";
const NEWER = "2e4f6081-3c5d-4e7f-8a91-b2c3d4e5f607";
const OWN = "3f507192-4d6e-4f80-9ba2-c3d4e5f60718";
const line = (conversationId: string) => ({ sessionId: SESSION, conversationId, cwd: "/work", startedAt: 1 });

// What each read of the agy log yields; a refresh pauses on `gate` after its first line.
const reader = vi.hoisted(() => ({
  reads: 0,
  boot: [] as string[],
  refresh: [] as string[],
  // When set, a refresh's lines are the file's lines at the moment the read starts, not `refresh`.
  fromDisk: false,
  gate: Promise.resolve(),
  open: () => {},
}));

let home: string;

async function idsOnDisk(file: string): Promise<string[]> {
  const { readFile } = await import("node:fs/promises");
  const text = await readFile(file, "utf8").catch(() => "");
  return [GUESS, ...text.split("\n").flatMap((row) => (row.trim() ? [JSON.parse(row).conversationId] : []))];
}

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
        const onDisk = reader.fromDisk && reader.reads > 1 ? await idsOnDisk(file) : null;
        const ids = onDisk ?? (reader.reads === 1 ? reader.boot : reader.refresh);
        for (const [index, id] of ids.entries()) {
          if (reader.reads > 1 && index === 1) await reader.gate;
          onRecord(line(id));
        }
      },
    };
  });
  reader.reads = 0;
  reader.boot = [GUESS, SETTLED];
  reader.refresh = [GUESS, NEWER];
  reader.fromDisk = false;
  reader.gate = new Promise<void>((resolve) => {
    reader.open = resolve;
  });
});

afterEach(async () => {
  // The own-write case queues a real append into this home; let it land before the home is removed.
  const { whenSessionStatePersisted } = await import("../../../server/session/reaping/persist-drain.js");
  await whenSessionStatePersisted();
  vi.doUnmock("node:os");
  vi.doUnmock("../../../server/infra/fs/jsonl-file.js");
  vi.resetModules();
  await rm(home, { recursive: true, force: true });
});

async function bootRegistry() {
  const registry = await import("../../../server/session/registry.js");
  await registry.antigravityConversationsHydrated;
  return registry;
}

describe("refreshAntigravityConversations / refreshAgentConversations", () => {
  it("keeps the settled answer visible mid-read, then publishes the newer one", async () => {
    const registry = await bootRegistry();
    expect(registry.antigravityConversations.get(SESSION)?.conversationId).toBe(SETTLED);

    const refreshing = registry.refreshAntigravityConversations();
    await vi.waitFor(() => expect(reader.reads).toBe(2));
    expect(registry.antigravityConversations.get(SESSION)?.conversationId).toBe(SETTLED);
    reader.open();
    await refreshing;
    expect(registry.antigravityConversations.get(SESSION)?.conversationId).toBe(NEWER);
  });

  it("leaves a session this process recorded during the read alone", async () => {
    const registry = await bootRegistry();
    const refreshing = registry.refreshAgentConversations();
    await vi.waitFor(() => expect(reader.reads).toBe(2));
    registry.rememberAntigravityConversation(SESSION, OWN, "/work");
    reader.open();
    await refreshing;
    expect(registry.antigravityConversations.get(SESSION)?.conversationId).toBe(OWN);
  });

  // Several servers can share one home (#4077). Once this process's own line is on disk, a later
  // line another server appended for the same session is the newer answer and must be taken.
  it("takes another server's later line over an own write that already reached the file", async () => {
    const registry = await bootRegistry();
    registry.rememberAntigravityConversation(SESSION, OWN, "/work");
    const { whenSessionStatePersisted } = await import("../../../server/session/reaping/persist-drain.js");
    await whenSessionStatePersisted();
    reader.refresh = [OWN, NEWER];
    reader.open();
    await registry.refreshAgentConversations();
    expect(registry.antigravityConversations.get(SESSION)?.conversationId).toBe(NEWER);
  });

  // A refresh asked for right after a write must read the file only once that write has landed:
  // read earlier, the file still holds the older line, and the write is no longer protected.
  it("waits for its own pending write before reading", async () => {
    const registry = await bootRegistry();
    reader.fromDisk = true;
    reader.open();
    registry.rememberAntigravityConversation(SESSION, OWN, "/work");
    await registry.refreshAgentConversations();
    expect(registry.antigravityConversations.get(SESSION)?.conversationId).toBe(OWN);
  });

  // An append that failed never reached the file, so the file's line is older than what this
  // process holds; a refresh must not put it back.
  it("keeps an own write whose append failed", async () => {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(path.join(home, ".mulmoterminal"), "not a directory");
    const registry = await bootRegistry();
    registry.rememberAntigravityConversation(SESSION, OWN, "/work");
    const { whenSessionStatePersisted } = await import("../../../server/session/reaping/persist-drain.js");
    await whenSessionStatePersisted();
    reader.open();
    await registry.refreshAgentConversations();
    expect(registry.antigravityConversations.get(SESSION)?.conversationId).toBe(OWN);
  });
});

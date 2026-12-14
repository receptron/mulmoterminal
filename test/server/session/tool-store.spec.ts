// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { capToolOutput, createSessionStore, createToolStores, toolCallsChannel } from "../../../server/session/tool-store.js";
import { isRecord } from "../../../common/isRecord.js";

// Captured before any spy replaces the property, so a mock can still do the real write.
const actualWriteFile = fs.writeFile;
// Longer than the store's own coalescing window, so a save made after this starts a new write.
const PAST_THE_SAVE_WINDOW_MS = 60;

const SESSION = "11111111-2222-4333-8444-555555555555";
const OTHER = "99999999-2222-4333-8444-555555555555";

describe("capToolOutput", () => {
  it("passes a short string through untouched", () => {
    expect(capToolOutput("hello")).toBe("hello");
  });

  it("truncates a long string and says how much it dropped", () => {
    const out = capToolOutput("x".repeat(20_050));
    expect(typeof out).toBe("string");
    expect(String(out)).toContain("truncated 50 chars");
    expect(String(out).length).toBeLessThan(20_100);
  });

  it("keeps a string exactly at the cap whole", () => {
    expect(capToolOutput("x".repeat(20_000))).toBe("x".repeat(20_000));
  });

  // Only strings are capped — a structured output would be destroyed by slicing.
  it("leaves non-strings alone", () => {
    const obj = { a: 1 };
    expect(capToolOutput(obj)).toBe(obj);
    expect(capToolOutput(undefined)).toBeUndefined();
    expect(capToolOutput(null)).toBeNull();
    expect(capToolOutput(42)).toBe(42);
  });
});

describe("toolCallsChannel", () => {
  it("namespaces per session", () => {
    expect(toolCallsChannel("abc")).toBe("toolcalls:abc");
    expect(toolCallsChannel("abc")).not.toBe(toolCallsChannel("abd"));
  });
});

// The store now validates what it reads back, so the spec's element type needs a guard too.
const isThing = (value: unknown): value is { n: number } => isRecord(value) && typeof value.n === "number";

describe("createSessionStore", () => {
  let root = "";

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "mt-store-"));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("starts empty and persists what it is given", async () => {
    const store = createSessionStore("things", isThing, root);
    const list = await store.get(SESSION);
    expect(list).toEqual([]);
    list.push({ n: 1 });
    await store.save(SESSION);
    expect(JSON.parse(await fs.readFile(path.join(root, "things", `${SESSION}.json`), "utf8"))).toEqual([{ n: 1 }]);
  });

  // A tool call saves twice (PreToolUse, then PostToolUse), and each save re-serialises the whole
  // list. Both landing in one write is the point of the coalescing window (#1507).
  it("folds saves that land in one window into a single write", async () => {
    let writes = 0;
    const store = createSessionStore("things", isThing, root);
    const list = await store.get(SESSION);
    const file = path.join(root, "things", `${SESSION}.json`);
    const spy = vi.spyOn(fs, "writeFile").mockImplementation((...args: Parameters<typeof fs.writeFile>) => {
      writes++;
      return actualWriteFile(...args);
    });
    list.push({ n: 1 });
    const first = store.save(SESSION);
    list.push({ n: 2 });
    const second = store.save(SESSION);
    expect(second).toBe(first); // the second call joins the pending write rather than adding one
    await Promise.all([first, second]);
    spy.mockRestore();
    expect(writes).toBe(1);
    // And the one write carries BOTH changes, not just the one that scheduled it.
    expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual([{ n: 1 }, { n: 2 }]);
  });

  it("writes again for a save that arrives after the window has closed", async () => {
    const store = createSessionStore("things", isThing, root);
    const list = await store.get(SESSION);
    const file = path.join(root, "things", `${SESSION}.json`);
    list.push({ n: 1 });
    await store.save(SESSION);
    list.push({ n: 2 });
    await store.save(SESSION);
    expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual([{ n: 1 }, { n: 2 }]);
  });

  // Two writeFile calls truncating and refilling one path at once can leave a file that is
  // neither version, so a save must queue behind whatever is already writing.
  it("never runs two writes for one session at the same time", async () => {
    const store = createSessionStore("things", isThing, root);
    const list = await store.get(SESSION);
    let concurrent = 0;
    let peak = 0;
    const spy = vi.spyOn(fs, "writeFile").mockImplementation(async (...args: Parameters<typeof fs.writeFile>) => {
      peak = Math.max(peak, ++concurrent);
      await new Promise((r) => setTimeout(r, 20));
      concurrent--;
      return actualWriteFile(...args);
    });
    list.push({ n: 1 });
    const saves = [store.save(SESSION)];
    await new Promise((r) => setTimeout(r, PAST_THE_SAVE_WINDOW_MS)); // let the first write start
    list.push({ n: 2 });
    saves.push(store.save(SESSION));
    await Promise.all(saves);
    spy.mockRestore();
    expect(peak).toBe(1);
  });

  // A write slower than the coalescing window is where a naive queue grows one entry per save —
  // and since each write serialises the list as it stands when it RUNS, they would all put the
  // same bytes on disk. Everything arriving before the waiting write starts must fold into it.
  it("keeps at most one write waiting, however many saves arrive while one is running", async () => {
    let writes = 0;
    const store = createSessionStore("things", isThing, root);
    const list = await store.get(SESSION);
    const spy = vi.spyOn(fs, "writeFile").mockImplementation(async (...args: Parameters<typeof fs.writeFile>) => {
      writes++;
      await new Promise((r) => setTimeout(r, 150)); // slower than the window, so saves pile up behind it
      return actualWriteFile(...args);
    });
    list.push({ n: 0 });
    const saves = [store.save(SESSION)];
    await new Promise((r) => setTimeout(r, PAST_THE_SAVE_WINDOW_MS)); // the first write is now running
    for (let i = 1; i <= 5; i++) {
      list.push({ n: i });
      saves.push(store.save(SESSION));
      await new Promise((r) => setTimeout(r, 15));
    }
    await Promise.all(saves);
    spy.mockRestore();
    expect(writes).toBe(2); // the one that was running, plus one carrying all five
    expect(JSON.parse(await fs.readFile(path.join(root, "things", `${SESSION}.json`), "utf8"))).toEqual([
      { n: 0 },
      { n: 1 },
      { n: 2 },
      { n: 3 },
      { n: 4 },
      { n: 5 },
    ]);
  });

  it("reloads a session's list from disk in a fresh store", async () => {
    await fs.mkdir(path.join(root, "things"), { recursive: true });
    await fs.writeFile(path.join(root, "things", `${SESSION}.json`), JSON.stringify([{ n: 7 }]));
    expect(await createSessionStore("things", isThing, root).get(SESSION)).toEqual([{ n: 7 }]);
  });

  it("hands back the SAME array each time, since callers mutate in place", async () => {
    const store = createSessionStore("things", isThing, root);
    const first = await store.get(SESSION);
    first.push({ n: 1 });
    expect(await store.get(SESSION)).toBe(first);
  });

  it("dedupes concurrent first loads into one list", async () => {
    const store = createSessionStore("things", isThing, root);
    const [a, b] = await Promise.all([store.get(SESSION), store.get(SESSION)]);
    expect(a).toBe(b);
  });

  it("keeps sessions apart", async () => {
    const store = createSessionStore("things", isThing, root);
    (await store.get(SESSION)).push({ n: 1 });
    expect(await store.get(OTHER)).toEqual([]);
  });

  it("starts empty when the file is corrupt or not an array", async () => {
    await fs.mkdir(path.join(root, "things"), { recursive: true });
    await fs.writeFile(path.join(root, "things", `${SESSION}.json`), "{not json");
    expect(await createSessionStore("things", isThing, root).get(SESSION)).toEqual([]);
    await fs.writeFile(path.join(root, "things", `${OTHER}.json`), '{"a":1}');
    expect(await createSessionStore("things", isThing, root).get(OTHER)).toEqual([]);
  });

  // The id becomes a filename, so a bad one must never reach the disk.
  it("refuses to read or write an id that is not a session uuid", async () => {
    const store = createSessionStore("things", isThing, root);
    const list = await store.get("../escape");
    expect(list).toEqual([]);
    list.push({ n: 1 });
    await store.save("../escape");
    await expect(fs.stat(path.join(root, "escape.json"))).rejects.toThrow();
    await expect(fs.stat(path.join(root, "things"))).rejects.toThrow();
  });

  // A second server rooted at the same MULMOTERMINAL_HOME owns this session and appends to its
  // file; a non-owning server that already cached the list must pick up the change on the next
  // read instead of holding the stale copy until it restarts. (#705)
  it("re-reads when the file changed since it was cached (another instance appended)", async () => {
    await fs.mkdir(path.join(root, "things"), { recursive: true });
    const file = path.join(root, "things", `${SESSION}.json`);
    await fs.writeFile(file, JSON.stringify([{ n: 1 }]));
    let mtime = 100;
    const store = createSessionStore("things", isThing, root, async () => mtime);
    expect(await store.get(SESSION)).toEqual([{ n: 1 }]); // cached at mtime 100

    await fs.writeFile(file, JSON.stringify([{ n: 1 }, { n: 2 }])); // the owning instance appended
    mtime = 200;
    expect(await store.get(SESSION)).toEqual([{ n: 1 }, { n: 2 }]); // newer mtime => re-read

    expect(await store.get(SESSION)).toEqual([{ n: 1 }, { n: 2 }]); // unchanged now => cached, no re-read
  });

  // The owning server writes via save(), which records the post-write mtime — so its next get()
  // returns the same working array it mutates in place, never re-reading its own write.
  it("does not re-read the store's own write (keeps the working array)", async () => {
    let mtime = 0;
    const store = createSessionStore("things", isThing, root, async () => mtime);
    const list = await store.get(SESSION);
    list.push({ n: 1 });
    mtime = 500; // the write below lands at this mtime
    await store.save(SESSION);
    expect(await store.get(SESSION)).toBe(list); // same array, no re-read
  });
});

describe("createToolStores", () => {
  let root = "";
  const publish = vi.fn();

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "mt-tools-"));
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  const stores = () => createToolStores({ publish, root });

  it("appends a tool result", async () => {
    const s = stores();
    await s.storeToolResult(SESSION, { uuid: "a", value: 1 });
    expect(await s.toolResultsStore.get(SESSION)).toEqual([{ uuid: "a", value: 1 }]);
  });

  // A form that re-emits after its state changes must update, not stack up.
  it("replaces a result with the same uuid in place", async () => {
    const s = stores();
    await s.storeToolResult(SESSION, { uuid: "a", value: 1 });
    await s.storeToolResult(SESSION, { uuid: "a", value: 2 });
    expect(await s.toolResultsStore.get(SESSION)).toEqual([{ uuid: "a", value: 2 }]);
  });

  // The collection placeholder the browser seeds when a chat is started from a collection view, and
  // the agent's own presentCollection card for it. Different writers, so different uuids — the
  // dedupe above cannot relate them, and without this the cell shows the same collection twice.
  // Settled HERE rather than in the browser because this is the list both writers append to: any
  // client-side check has a gap between asking and posting that the agent can arrive in.
  const seeded = (uuid: string, collectionSlug: string) => ({
    uuid,
    toolName: "presentCollection",
    data: { collectionSlug },
    syntheticCollection: true,
  });
  const agentCard = (uuid: string, collectionSlug: string) => ({ uuid, toolName: "presentCollection", data: { collectionSlug } });

  it("replaces a seeded collection placeholder with the agent's real card", async () => {
    const s = stores();
    expect(await s.storeToolResult(SESSION, seeded("seed", "invoices"))).toBe(true);
    expect(await s.storeToolResult(SESSION, agentCard("agent", "invoices"))).toBe(true);
    expect(await s.toolResultsStore.get(SESSION)).toEqual([agentCard("agent", "invoices")]);
  });

  // The other order, which is the race: our validation fetch resolves after the agent has already
  // presented. Storing the placeholder now would leave a duplicate that nothing later removes.
  it("drops a placeholder the agent's real card has already beaten, and says it did not store it", async () => {
    const s = stores();
    await s.storeToolResult(SESSION, agentCard("agent", "invoices"));
    expect(await s.storeToolResult(SESSION, seeded("seed", "invoices"))).toBe(false);
    expect(await s.toolResultsStore.get(SESSION)).toEqual([agentCard("agent", "invoices")]);
  });

  it("leaves a placeholder for a different collection alone", async () => {
    const s = stores();
    await s.storeToolResult(SESSION, seeded("seed", "invoices"));
    await s.storeToolResult(SESSION, agentCard("agent", "clients"));
    expect((await s.toolResultsStore.get(SESSION)).map((r) => r.uuid)).toEqual(["seed", "agent"]);
  });

  it("caps the result history at 50, keeping the newest", async () => {
    const s = stores();
    for (let i = 0; i < 55; i++) await s.storeToolResult(SESSION, { uuid: `u${i}` });
    const list = await s.toolResultsStore.get(SESSION);
    expect(list).toHaveLength(50);
    expect(list[0].uuid).toBe("u5");
    expect(list.at(-1)?.uuid).toBe("u54");
  });

  it("records a call as running, then completes the SAME entry", async () => {
    const s = stores();
    await s.recordToolCallStart(SESSION, { toolUseId: "t1", toolName: "Bash", toolInput: { command: "ls" } });
    await s.recordToolCallEnd(SESSION, { toolUseId: "t1", toolOutput: "done", durationMs: 12, status: "ok" });
    const list = await s.toolCallsStore.get(SESSION);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ toolUseId: "t1", toolName: "Bash", status: "ok", toolOutput: "done", durationMs: 12 });
  });

  // Which agent made a call decides which dialog it can close (#4031); the main agent has no key.
  it("keeps the subagent a call came from, and no key for the main agent", async () => {
    const s = stores();
    await s.recordToolCallStart(SESSION, { toolUseId: "t1", toolName: "Bash", agentId: "a1" });
    await s.recordToolCallStart(SESSION, { toolUseId: "t2", toolName: "Bash" });
    await s.recordToolCallEnd(SESSION, { toolUseId: "orphan", toolName: "Read", status: "ok", agentId: "a2" });
    await s.recordToolCallEnd(SESSION, { toolUseId: "orphan2", toolName: "Read", status: "ok" });
    const [sub, main, orphan, orphan2] = await s.toolCallsStore.get(SESSION);
    expect(sub?.agentId).toBe("a1");
    expect(orphan?.agentId).toBe("a2");
    expect([main, orphan2].map((call) => call && Object.hasOwn(call, "agentId"))).toEqual([false, false]);
  });

  it("keeps the agent through completion, on the channel and across a reload", async () => {
    const s = stores();
    await s.recordToolCallStart(SESSION, { toolUseId: "t1", toolName: "Bash", agentId: "a1" });
    await s.recordToolCallEnd(SESSION, { toolUseId: "t1", status: "completed" });
    await s.recordToolCallEnd(SESSION, { toolUseId: "orphan", toolName: "Read", status: "failed", agentId: "a2" });
    expect(publish.mock.calls.map(([, call]: unknown[]) => (isRecord(call) ? call.agentId : undefined))).toEqual(["a1", "a1", "a2"]);
    await expect
      .poll(async () => (await stores().toolCallsStore.get(SESSION)).map((call) => [call.toolUseId, call.status, call.agentId]))
      .toEqual([
        ["t1", "completed", "a1"],
        ["orphan", "failed", "a2"],
      ]);
  });

  // A subagent can call more tools than the cap while the main agent's dialog waits (#4031).
  it("keeps a waiting dialog's call through the cap, and drops it once it has finished", async () => {
    const s = stores();
    await s.recordToolCallStart(SESSION, { toolUseId: "q", toolName: "AskUserQuestion" });
    for (let i = 0; i < 200; i++) await s.recordToolCallStart(SESSION, { toolUseId: `s${i}`, toolName: "Bash", agentId: "a1" });
    const capped = await s.toolCallsStore.get(SESSION);
    expect(capped).toHaveLength(200);
    expect(capped.map((call) => call.toolUseId).slice(0, 2)).toEqual(["q", "s1"]);

    await s.recordToolCallEnd(SESSION, { toolUseId: "q", status: "completed" });
    await s.recordToolCallStart(SESSION, { toolUseId: "s200", toolName: "Bash", agentId: "a1" });
    expect((await s.toolCallsStore.get(SESSION)).map((call) => call.toolUseId).slice(0, 2)).toEqual(["s1", "s2"]);
  });

  it("keeps a waiting dialog's call when an unmatched end is what passes the cap", async () => {
    const s = stores();
    await s.recordToolCallStart(SESSION, { toolUseId: "q", toolName: "AskUserQuestion" });
    for (let i = 0; i < 199; i++) await s.recordToolCallStart(SESSION, { toolUseId: `s${i}`, toolName: "Bash", agentId: "a1" });
    await s.recordToolCallEnd(SESSION, { toolUseId: "orphan", toolName: "Read", status: "failed", agentId: "a1" });
    const capped = await s.toolCallsStore.get(SESSION);
    expect(capped).toHaveLength(200);
    expect(capped.map((call) => call.toolUseId).slice(0, 2)).toEqual(["q", "s1"]);
  });

  // Held calls can hold the list over the cap; the end that releases them brings it back.
  it("returns to the cap once the held calls finish", async () => {
    const s = stores();
    for (let i = 0; i < 201; i++) await s.recordToolCallStart(SESSION, { toolUseId: `t${i}`, toolName: "Bash", agentId: `a${i}` });
    expect(await s.toolCallsStore.get(SESSION)).toHaveLength(201);
    await s.recordToolCallEnd(SESSION, { toolUseId: "t0", status: "completed" });
    expect((await s.toolCallsStore.get(SESSION)).map((call) => call.toolUseId).slice(0, 1)).toEqual(["t1"]);
  });

  // Off disk, an entry whose agent is not a string is dropped: it would pair a dialog with nobody.
  it("drops a stored call whose agentId is not a string", async () => {
    await fs.mkdir(path.join(root, "toolcalls"), { recursive: true });
    const stored = [
      { toolUseId: "ok", status: "running", at: 1, agentId: "a1" },
      { toolUseId: "main", status: "running", at: 2 },
      { toolUseId: "bad", status: "running", at: 3, agentId: 7 },
    ];
    await fs.writeFile(path.join(root, "toolcalls", `${SESSION}.json`), JSON.stringify(stored));
    expect((await stores().toolCallsStore.get(SESSION)).map((call) => call.toolUseId)).toEqual(["ok", "main"]);
  });

  // PostToolUseFailure can arrive without a matching start (e.g. after a restart).
  it("creates an entry when an end arrives with no start", async () => {
    const s = stores();
    await s.recordToolCallEnd(SESSION, { toolUseId: "orphan", toolName: "Read", status: "error" });
    expect(await s.toolCallsStore.get(SESSION)).toHaveLength(1);
  });

  it("caps a long tool output when storing it", async () => {
    const s = stores();
    await s.recordToolCallEnd(SESSION, { toolUseId: "t1", toolOutput: "x".repeat(20_050), status: "ok" });
    expect(String((await s.toolCallsStore.get(SESSION))[0].toolOutput)).toContain("truncated");
  });

  it("publishes each call on the session's channel so the pane can follow it", async () => {
    const s = stores();
    await s.recordToolCallStart(SESSION, { toolUseId: "t1", toolName: "Bash" });
    await s.recordToolCallEnd(SESSION, { toolUseId: "t1", status: "ok" });
    expect(publish).toHaveBeenCalledTimes(2);
    expect(publish.mock.calls.every(([channel]) => channel === `toolcalls:${SESSION}`)).toBe(true);
  });

  it("writes under the injected root, never the real home", async () => {
    const s = stores();
    await s.storeToolResult(SESSION, { uuid: "a" });
    await s.recordToolCallStart(SESSION, { toolUseId: "t1" });
    // Persisting is fire-and-forget (see createSessionStore.save), so the directories
    // land a tick after these resolve — poll instead of racing the write.
    await expect.poll(async () => (await fs.readdir(root).catch(() => [])).sort()).toEqual(["toolcalls", "toolresults"]);
  });
});

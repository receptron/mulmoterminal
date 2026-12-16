import { vi } from "vitest";

// The server the tab specs open files against, answered in memory: three files, one kept version of
// each, and the knobs a spec turns to make a read fail, a save fail, or an answer wait.

const FILES = ["a.md", "b.ts", "c.ts"];
const HISTORY_ENTRY = { id: "000000000001000-001-b.ts.bak", at: 1000, bytes: 9 };

export interface Fs {
  writes: string[];
  /** Paths whose read fails, as a file deleted since it was remembered. */
  missing: Set<string>;
  /** Whether a save and a backup both fail, as with the server down. */
  unwritable: boolean;
  /** Paths over the server's edit cap: the text and version routes answer 413. */
  tooLarge: Set<string>;
  /** Every path the text route was asked for. */
  textReads: string[];
  /** What the version route answers for a path, when a spec sets it. */
  versions: Map<string, string>;
  /** Version answers from call number `from` on are held until `gate` resolves, to look at the
   *  pane mid-read. */
  versionHold: { from: number; gate: Promise<void> } | null;
  versionCalls: number;
  /** Saves wait on this while it is set, to act while leaving a file is still saving it. */
  writeHold: Promise<void> | null;
}

interface FakeAnswer {
  ok: boolean;
  status?: number;
  json: () => Promise<unknown>;
}

/** The version route, for a path a spec gave a version or took away; null leaves the default. */
async function versionAnswer(fs: Fs, path: string): Promise<FakeAnswer | null> {
  if (fs.missing.has(path)) return { ok: true, json: async () => ({ version: null }) };
  if (!fs.versions.has(path)) return null;
  fs.versionCalls += 1;
  if (fs.versionHold && fs.versionCalls >= fs.versionHold.from) await fs.versionHold.gate;
  return { ok: true, json: async () => ({ version: fs.versions.get(path) }) };
}

function textAnswer(fs: Fs, path: string): FakeAnswer {
  fs.textReads.push(path);
  if (fs.missing.has(path)) return { ok: false, status: 404, json: async () => ({ error: `no such file: ${path}` }) };
  if (path.endsWith(".png") || path.endsWith(".zip")) return { ok: false, status: 415, json: async () => ({ error: "this file is not text" }) };
  return { ok: true, json: async () => ({ text: `text of ${path}`, version: "v1" }) };
}

async function writeAnswer(fs: Fs, url: URL, path: string): Promise<FakeAnswer> {
  if (fs.unwritable) return { ok: false, status: 500, json: async () => ({ error: "disk full" }) };
  if (url.pathname.includes("/write") && fs.writeHold) await fs.writeHold;
  if (url.pathname.includes("/write")) fs.writes.push(path);
  return { ok: true, json: async () => ({ ok: true, version: "v2" }) };
}

export function mockFs(): Fs {
  const fs: Fs = {
    writes: [],
    missing: new Set(),
    unwritable: false,
    tooLarge: new Set(),
    textReads: [],
    versions: new Map(),
    versionHold: null,
    versionCalls: 0,
    writeHold: null,
  };
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "https://x");
    const path = url.searchParams.get("path") ?? "";
    if (url.pathname.includes("/list")) return { ok: true, json: async () => ({ entries: FILES.map((name) => ({ name, dir: false, size: 1 })) }) };
    // #2574: one kept version of every file.
    if (url.pathname.endsWith("/backups")) return { ok: true, json: async () => ({ backups: [HISTORY_ENTRY] }) };
    if (url.pathname.endsWith("/backup") && init?.method !== "PUT") return { ok: true, json: async () => ({ text: "kept text" }) };
    const reads = url.pathname.includes("/text") || url.pathname.includes("/version");
    if (reads && fs.tooLarge.has(path)) return { ok: false, status: 413, json: async () => ({ error: "file too large" }) };
    if (url.pathname.includes("/version")) {
      const answer = await versionAnswer(fs, path);
      if (answer) return answer;
    }
    if (url.pathname.includes("/text")) return textAnswer(fs, path);
    if (init?.method === "PUT" || init?.method === "POST") return writeAnswer(fs, url, path);
    return { ok: true, json: async () => ({ ok: true, version: "v2" }) };
  }) as unknown as typeof fetch;
  return fs;
}

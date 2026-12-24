// @vitest-environment node
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createOfficeDocuments, type OfficeDocuments } from "../../../server/office/documents.js";
import { createDocumentStore } from "../../../server/office/documentStore.js";

// Which conversation opening a document goes back to, and which are closed: by time, or by how much
// has been written (common/officeDocuments.ts).

const REL = "artifacts/documents/plan.md";
const HOUR = 60 * 60 * 1000;

let root: string;
let clock: number;
let working: Set<string>;
let presumedIdle: Set<string>;
/** When each conversation was last written and how much; one not here has had nothing said in it. */
let written: Map<string, { at: number; bytes: number }>;
let documents: OfficeDocuments;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "office-conversations-"));
  const workspace = path.join(root, "ws");
  await mkdir(path.dirname(path.join(workspace, REL)), { recursive: true });
  await writeFile(path.join(workspace, REL), "# Plan\n\nfirst\n");
  clock = 1000;
  working = new Set();
  presumedIdle = new Set();
  written = new Map();
  documents = createOfficeDocuments({
    store: createDocumentStore(path.join(root, "store")),
    workspace,
    replyOf: async () => "Wrote it.",
    working: (id) => working.has(id),
    presumedIdle: (id) => presumedIdle.has(id),
    now: () => clock,
    written: async (id) => written.get(id) ?? null,
  });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** A document made by conversation "a". */
async function make(): Promise<string> {
  await documents.noteToolResult("a", { toolName: "presentDocument", data: { markdown: REL, docPath: REL } }, true);
  const [row] = await documents.list();
  if (!row) throw new Error("the document was not listed");
  return row.id;
}

describe("the conversations about a document", () => {
  // Closing one ends its agent.
  it("does not close one that is only taken to be idle, by its size or by its age", async () => {
    const id = await make();
    written.set("a", { at: clock, bytes: 3 * 1024 * 1024 });
    presumedIdle.add("a");
    expect(await documents.conversations(id)).toEqual({ open: "a", closed: [] });
    clock += 13 * HOUR;
    expect(await documents.conversations(id)).toEqual({ open: "a", closed: [] });
    presumedIdle.clear();
    expect(await documents.conversations(id)).toEqual({ open: null, closed: ["a"] });
  });

  it("goes back to the one that made it while it is recent, and to none once it is closed", async () => {
    const id = await make();
    written.set("a", { at: clock, bytes: 1000 });
    expect(await documents.conversations(id)).toEqual({ open: "a", closed: [] });
    clock += 13 * HOUR;
    expect(await documents.conversations(id)).toEqual({ open: null, closed: ["a"] });
    // Not while it is in the middle of a turn.
    working.add("a");
    expect(await documents.conversations(id)).toEqual({ open: "a", closed: [] });
  });

  it("passes over a conversation opened from it in which nothing was said", async () => {
    const id = await make();
    written.set("a", { at: clock, bytes: 1000 });
    await documents.open(id, "b");
    expect(await documents.conversations(id)).toEqual({ open: "a", closed: [] });
  });

  it("closes one that has grown too large, and knows no such document", async () => {
    const id = await make();
    written.set("a", { at: clock, bytes: 3 * 1024 * 1024 });
    expect(await documents.conversations(id)).toEqual({ open: null, closed: ["a"] });
    expect(await documents.conversations("nope")).toBeNull();
  });

  it("goes back to none when what was written cannot be read", async () => {
    const id = await make();
    const unreadable = createOfficeDocuments({
      store: createDocumentStore(path.join(root, "store")),
      workspace: path.join(root, "ws"),
      replyOf: async () => null,
      written: async () => Promise.reject(new Error("no such file")),
    });
    expect(await unreadable.conversations(id)).toEqual({ open: null, closed: [] });
  });
});

// @vitest-environment node
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createOfficeDocuments, presentedFile, titleOf, type OfficeDocuments } from "../../../server/office/documents.js";
import { createDocumentStore } from "../../../server/office/documentStore.js";

let root: string;
let workspace: string;
let file: string;
let reply: string | null;
let clock: number;
let documents: OfficeDocuments;

const REL = "artifacts/documents/2026/11/plan-abc.md";
const shown = (rel = REL) => ({ toolName: "presentDocument", data: { markdown: rel, docPath: rel } });
/** A second set of documents over the same directory: what a restarted server reads. */
const restarted = (on = workspace): OfficeDocuments =>
  createOfficeDocuments({ store: createDocumentStore(path.join(root, "store")), workspace: on, replyOf: async () => reply, now: () => clock });

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "office-docs-"));
  workspace = path.join(root, "ws");
  file = path.join(workspace, REL);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, "# Plan\n\nfirst\n");
  reply = null;
  clock = 1000;
  documents = restarted();
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** The agent in session `a` makes the document and ends its turn. */
async function make(): Promise<string> {
  await documents.noteToolResult("a", shown(), true);
  reply = "Wrote it.\n\n---\nRequest: a plan. Done: first draft.";
  await documents.noteTurnEnded("a");
  const [row] = await documents.list();
  if (!row) throw new Error("the document was not listed");
  return row.id;
}

describe("presentedFile", () => {
  it("takes a file under the workspace's artifacts, however the tool names it", () => {
    expect(presentedFile(shown(), "/ws")).toEqual({ kind: "document", file: `/ws/${REL}` });
    expect(presentedFile(shown(`/ws/${REL}`), "/ws")).toEqual({ kind: "document", file: `/ws/${REL}` });
    expect(presentedFile({ toolName: "presentSpreadsheet", data: { sheets: "artifacts/spreadsheets/2026/11/x.json" } }, "/ws")?.kind).toBe("spreadsheet");
    expect(presentedFile({ toolName: "presentMulmoScript", data: { filePath: "stories/deck.json" } }, "/ws")).toEqual({
      kind: "slides",
      file: "/ws/artifacts/stories/deck.json",
    });
  });

  // An agent asked for an article wrote it to a folder of the user's own, and it was not listed.
  it("takes a file the agent wrote in a folder of the user's own in the workspace", () => {
    expect(presentedFile(shown("/ws/mag2/article.md"), "/ws")).toEqual({ kind: "document", file: "/ws/mag2/article.md" });
  });

  it("leaves alone a file elsewhere, a path that climbs out, a hidden folder, and a tool that makes no document", () => {
    expect(presentedFile(shown("/repo/README.md"), "/ws")).toBeNull();
    expect(presentedFile(shown("/ws-other/a.md"), "/ws")).toBeNull();
    expect(presentedFile(shown("artifacts/../../etc/passwd.md"), "/ws")).toBeNull();
    expect(presentedFile(shown("/ws/.claude/skills/x/SKILL.md"), "/ws")).toBeNull();
    expect(presentedFile({ toolName: "presentChart", data: { filePath: "artifacts/charts/x.chart.json" } }, "/ws")).toBeNull();
    expect(presentedFile({ toolName: "presentDocument", data: null }, "/ws")).toBeNull();
  });
});

describe("titleOf", () => {
  const at = (kind: "document" | "spreadsheet" | "slides", name: string) => ({ kind, file: `/ws/artifacts/${name}` });
  it("prefers the tool's title, then the document's own, then the file's name", () => {
    expect(titleOf({ toolName: "t", title: " Given " }, at("document", "a.md"), "# Heading")).toBe("Given");
    expect(titleOf({ toolName: "t" }, at("document", "a.md"), "intro\n# Heading \n## Sub")).toBe("Heading");
    expect(titleOf({ toolName: "t" }, at("slides", "deck.json"), '{"title":"Deck"}')).toBe("Deck");
    expect(titleOf({ toolName: "t" }, at("spreadsheet", "x.json"), '[{"name":"Sales"}]')).toBe("Sales");
    expect(titleOf({ toolName: "t" }, at("spreadsheet", "abc123.json"), "not json")).toBe("abc123");
  });
});

describe("a document through its life", () => {
  it("is listed once an agent presents it, with the note from the turn that made it", async () => {
    await make();
    expect(await documents.list()).toEqual([
      { id: expect.any(String), title: "Plan", kind: "document", updatedAt: 1000, versions: 1, note: "Request: a plan. Done: first draft.", sessions: ["a"] },
    ]);
  });

  it("tells the conversation that made it nothing with its next message", async () => {
    await make();
    expect(await documents.contextForPrompt("a")).toBe("");
  });

  it("is not started by a file the user opened in a pane themselves", async () => {
    await documents.noteToolResult("a", shown(), false);
    expect(await documents.list()).toEqual([]);
  });

  it("introduces itself, with the earlier note, to a conversation opened from it, and only once", async () => {
    const id = await make();
    expect((await documents.open(id, "b"))?.toolName).toBe("presentDocument");
    const context = await documents.contextForPrompt("b");
    expect(context).toContain('the document "Plan"');
    expect(context).toContain(`File: ${file}`);
    expect(context).toContain("Request: a plan. Done: first draft.");
    expect(await documents.contextForPrompt("b")).toBe("");
  });

  it("answers null for a document that does not exist", async () => {
    expect(await documents.open("nope", "b")).toBeNull();
  });

  it("tells a conversation what the user changed by hand since its last turn, once", async () => {
    await make();
    await writeFile(file, "# Plan\n\nfirst, edited by hand\n");
    const context = await documents.contextForPrompt("a");
    expect(context).toContain("the user edited");
    expect(context).toContain("-3: first");
    expect(context).toContain("+3: first, edited by hand");
    expect(await documents.contextForPrompt("a")).toBe("");
    expect((await documents.list())[0]?.versions).toBe(2);
  });

  it("tells of a second edit after a turn that only answered a question", async () => {
    await make();
    await writeFile(file, "# Plan\n\none\n");
    expect(await documents.contextForPrompt("a")).toContain("+3: one");
    reply = "It has one line.";
    await documents.noteTurnEnded("a");
    await writeFile(file, "# Plan\n\ntwo\n");
    const context = await documents.contextForPrompt("a");
    expect(context).toContain("-3: one");
    expect(context).toContain("+3: two");
  });

  it("drops the copies of versions past the limit", async () => {
    const id = await make();
    for (let n = 0; n < 25; n += 1) {
      await writeFile(file, `# Plan\n\nrevision ${n}\n`);
      await documents.noteTurnEnded("a");
    }
    expect((await documents.list())[0]?.versions).toBe(20);
    expect(await readdir(path.join(root, "store", id, "versions"))).toHaveLength(20);
  });

  it("still tells of a save the user made while the agent's turn was running", async () => {
    await make();
    await writeFile(file, "# Plan\n\nby hand\n");
    await documents.noteUserSave();
    await writeFile(file, "# Plan\n\nby hand\n\nand by the agent\n");
    await documents.noteTurnEnded("a");
    expect(await documents.contextForPrompt("a")).toContain("the user edited");
  });

  it("takes no note from a conversation that only asked about the document", async () => {
    const id = await make();
    await documents.open(id, "b");
    await documents.contextForPrompt("b");
    reply = "It has one section.";
    await documents.noteTurnEnded("b");
    expect((await documents.list())[0]?.note).toBe("Request: a plan. Done: first draft.");
  });

  it("keeps the note when a later turn only answers a question, and replaces it when one changes the document", async () => {
    await make();
    reply = "Section 1 says first.";
    await documents.noteTurnEnded("a");
    expect((await documents.list())[0]?.note).toBe("Request: a plan. Done: first draft.");
    await writeFile(file, "# Plan\n\nsecond\n");
    reply = "Rewrote section 1.";
    await documents.noteTurnEnded("a");
    expect((await documents.list())[0]?.note).toBe("Rewrote section 1.");
  });

  it("takes the note from what the turn's own end said, before anything read back", async () => {
    await documents.noteToolResult("a", shown(), true);
    reply = null;
    await documents.noteTurnEnded("a", "Made the plan.");
    expect((await documents.list())[0]?.note).toBe("Made the plan.");
  });

  it("follows a revision the same conversation presents as a new file under the same title", async () => {
    const id = await make();
    const second = "artifacts/documents/2026/11/plan-def.md";
    await writeFile(path.join(workspace, second), "# Plan\n\nrewritten\n");
    await documents.noteToolResult("a", shown(second), true);
    const rows = await documents.list();
    expect(rows.map((row) => [row.id, row.versions])).toEqual([[id, 2]]);
  });

  // The store is the host's, and a card names its file from the workspace it was made in.
  it("is not listed, opened or told about by a server started on another workspace", async () => {
    const id = await make();
    const elsewhere = restarted(path.join(root, "other-ws"));
    expect(await elsewhere.list()).toEqual([]);
    expect(await elsewhere.open(id, "b")).toBeNull();
    expect(await elsewhere.contextForPrompt("a")).toBe("");
    expect((await restarted().list()).map((row) => row.id)).toEqual([id]);
  });

  it("is still there, with what each conversation has been told, after the server restarts", async () => {
    const id = await make();
    await documents.open(id, "b");
    await documents.contextForPrompt("b");
    documents = restarted();
    expect((await documents.list()).map((row) => row.sessions)).toEqual([["b", "a"]]);
    expect(await documents.contextForPrompt("b")).toBe("");
  });
});

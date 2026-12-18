// @vitest-environment node
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createOfficeDocuments, presentedFile, titleOf, type OfficeDocuments } from "../../../server/office/documents.js";
import { isRecord } from "../../../common/isRecord.js";
import { createDocumentStore } from "../../../server/office/documentStore.js";
import { MAX_VERSIONS } from "../../../server/office/documentRecord.js";

let root: string;
let workspace: string;
let file: string;
let reply: string | null;
let clock: number;
let documents: OfficeDocuments;
/** The sessions whose agent is in the middle of a turn. */
let working: Set<string>;
/** The cards put in other conversations' panes: [session, the file the card shows]. */
let shownCards: [string, unknown][];

const REL = "artifacts/documents/2026/11/plan-abc.md";
const shown = (rel = REL) => ({ toolName: "presentDocument", data: { markdown: rel, docPath: rel } });
/** A second set of documents over the same directory: what a restarted server reads. */
const restarted = (on = workspace): OfficeDocuments =>
  createOfficeDocuments({
    store: createDocumentStore(path.join(root, "store")),
    workspace: on,
    replyOf: async () => reply,
    working: (id) => working.has(id),
    showCard: (sessionId, card) => shownCards.push([sessionId, isRecord(card.data) ? card.data.docPath : null]),
    now: () => clock,
  });

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "office-docs-"));
  workspace = path.join(root, "ws");
  file = path.join(workspace, REL);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, "# Plan\n\nfirst\n");
  reply = null;
  working = new Set();
  shownCards = [];
  clock = 1000;
  documents = restarted();
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** What `sessionId` is told with its next message, once the message has been delivered. */
async function told(on: OfficeDocuments, sessionId: string): Promise<string> {
  const context = await on.contextForPrompt(sessionId);
  await context.delivered();
  return context.text;
}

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
  // Built with `path`, so the same cases hold where a path has a drive and backslashes.
  const WS = path.resolve("/ws");
  const inWs = (...parts: string[]): string => path.join(WS, ...parts);

  it("takes a file under the workspace's artifacts, however the tool names it", () => {
    expect(presentedFile(shown(), WS)).toEqual({ kind: "document", file: inWs(REL) });
    expect(presentedFile(shown(inWs(REL)), WS)).toEqual({ kind: "document", file: inWs(REL) });
    expect(presentedFile({ toolName: "presentSpreadsheet", data: { sheets: "artifacts/spreadsheets/2026/11/x.json" } }, WS)?.kind).toBe("spreadsheet");
    expect(presentedFile({ toolName: "presentMulmoScript", data: { filePath: "stories/deck.json" } }, WS)).toEqual({
      kind: "slides",
      file: inWs("artifacts/stories/deck.json"),
    });
  });

  // Decided: a document is made under artifacts. One an agent wrote into a folder of the user's own
  // is not taken in by widening this rule; the agent is told where to make it instead.
  it("leaves alone a file elsewhere in the workspace or outside it, a path that climbs out, and a tool that makes no document", () => {
    expect(presentedFile(shown(inWs("mag2/article.md")), WS)).toBeNull();
    expect(presentedFile(shown(path.resolve("/repo/README.md")), WS)).toBeNull();
    expect(presentedFile(shown("artifacts/../../etc/passwd.md"), WS)).toBeNull();
    expect(presentedFile({ toolName: "presentChart", data: { filePath: "artifacts/charts/x.chart.json" } }, WS)).toBeNull();
    expect(presentedFile({ toolName: "presentDocument", data: null }, WS)).toBeNull();
  });

  // Its path is from that root: against the artifacts it could name another deck entirely.
  it("leaves alone a deck that names a root of its own", () => {
    expect(presentedFile({ toolName: "presentMulmoScript", data: { filePath: "stories/deck.json", root: "workspace" } }, WS)).toBeNull();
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
  // The office's document tabs read the list when a turn ends, with the turn's own write not awaited.
  it("is listed by a read made while its recording is still in flight", async () => {
    const recording = documents.noteToolResult("a", shown(), true);
    const rows = await documents.list();
    await recording;
    expect(rows.map((row) => row.sessions)).toEqual([["a"]]);
  });

  it("is listed once an agent presents it, with the note from the turn that made it", async () => {
    await make();
    expect(await documents.list()).toEqual([
      {
        id: expect.any(String),
        title: "Plan",
        kind: "document",
        updatedAt: 1000,
        versions: 1,
        note: "Request: a plan. Done: first draft.",
        // The same note with whose conversation it is about and when: what a later conversation starts from.
        notes: [{ session: "a", at: expect.any(Number), text: "Request: a plan. Done: first draft." }],
        sessions: ["a"],
      },
    ]);
  });

  it("tells the conversation that made it nothing with its next message", async () => {
    await make();
    expect(await told(documents, "a")).toBe("");
  });

  it("is not started by a file the user opened in a pane themselves", async () => {
    await documents.noteToolResult("a", shown(), false);
    expect(await documents.list()).toEqual([]);
  });

  it("introduces itself, with the earlier note, to a conversation opened from it, and only once", async () => {
    const id = await make();
    expect((await documents.open(id, "b"))?.toolName).toBe("presentDocument");
    const context = await told(documents, "b");
    expect(context).toContain('the document "Plan"');
    expect(context).toContain(`File: ${file}`);
    expect(context).toContain("Request: a plan. Done: first draft.");
    expect(await told(documents, "b")).toBe("");
  });

  // The hook that carries it can give up waiting; what was not delivered has not been told.
  it("tells again what was prepared and never delivered", async () => {
    const id = await make();
    await documents.open(id, "b");
    const lost = await documents.contextForPrompt("b");
    expect(lost.text).toContain("This conversation is about");
    expect(await told(documents, "b")).toContain("This conversation is about");
    expect(await told(documents, "b")).toBe("");
  });

  it("does not count as told an edit made between preparing the message and delivering it", async () => {
    await make();
    await writeFile(file, "# Plan\n\none\n");
    const first = await documents.contextForPrompt("a");
    await writeFile(file, "# Plan\n\ntwo\n");
    await documents.noteUserSave([{ name: REL, deck: false }]);
    await first.delivered();
    expect(await told(documents, "a")).toContain("+3: two");
  });

  // A `/clear` between preparing the message and delivering it starts a conversation that was not told.
  it("does not count as told what was prepared for the conversation before a move", async () => {
    const id = await make();
    await documents.open(id, "b");
    const prepared = await documents.contextForPrompt("b");
    expect(prepared.text).toContain('the document "Plan"');
    await documents.noteConversationChanged("b");
    await prepared.delivered();
    expect(await told(documents, "b")).toContain('the document "Plan"');
  });

  it("answers null for a document that does not exist", async () => {
    expect(await documents.open("nope", "b")).toBeNull();
  });

  it("tells a conversation what the user changed by hand since its last turn, once", async () => {
    await make();
    await writeFile(file, "# Plan\n\nfirst, edited by hand\n");
    const context = await told(documents, "a");
    expect(context).toContain("the user edited");
    expect(context).toContain("-3: first");
    expect(context).toContain("+3: first, edited by hand");
    expect(await told(documents, "a")).toBe("");
    expect((await documents.list())[0]?.versions).toBe(2);
  });

  it("tells of a second edit after a turn that only answered a question", async () => {
    await make();
    await writeFile(file, "# Plan\n\none\n");
    expect(await told(documents, "a")).toContain("+3: one");
    reply = "It has one line.";
    await documents.noteTurnEnded("a");
    await writeFile(file, "# Plan\n\ntwo\n");
    const context = await told(documents, "a");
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
    await documents.noteUserSave([{ name: REL, deck: false }]);
    await writeFile(file, "# Plan\n\nby hand\n\nand by the agent\n");
    await documents.noteTurnEnded("a");
    expect(await told(documents, "a")).toContain("the user edited");
  });

  it("takes no note from a conversation that only asked about the document", async () => {
    const id = await make();
    await documents.open(id, "b");
    await told(documents, "b");
    reply = "It has one section.";
    await documents.noteTurnEnded("b");
    expect((await documents.list())[0]?.note).toBe("Request: a plan. Done: first draft.");
  });

  // A save of one document used to record every document's changes as the user's.
  it("does not take an agent's half-made change to one document for the user's when they save another", async () => {
    await make();
    const other = "artifacts/documents/2026/11/other.md";
    await writeFile(path.join(workspace, other), "# Other\n");
    await documents.noteToolResult("b", shown(other), true);
    await documents.noteTurnEnded("b", "Made the other.");
    await writeFile(file, "# Plan\n\nthe agent, half way\n");
    await documents.noteUserSave([{ name: other, deck: false }]);
    await documents.noteTurnEnded("a", "Rewrote it.");
    expect(await told(documents, "a")).toBe("");
  });

  it("recognises a save that names its file from the artifacts directory, as a deck's does", async () => {
    const deck = path.join(workspace, "artifacts/stories/deck.json");
    await mkdir(path.dirname(deck), { recursive: true });
    await writeFile(deck, '{"title":"Deck","beats":[]}');
    await documents.noteToolResult("a", { toolName: "presentMulmoScript", data: { filePath: "stories/deck.json" } }, true);
    await documents.noteTurnEnded("a", "Made the deck.");
    await writeFile(deck, '{"title":"Deck","beats":[{"text":"by hand"}]}');
    await documents.noteUserSave([{ name: "stories/deck.json", deck: true }]);
    await writeFile(deck, '{"title":"Deck","beats":[{"text":"by hand"},{"text":"agent"}]}');
    await documents.noteTurnEnded("a", "Added a beat.");
    expect(await told(documents, "a")).toContain("the user edited");
  });

  it("introduces the document again to the conversation a session moved to", async () => {
    const id = await make();
    await documents.open(id, "b");
    expect(await told(documents, "b")).toContain("This conversation is about");
    expect(await told(documents, "b")).toBe("");
    await documents.noteConversationChanged("b");
    expect(await told(documents, "b")).toContain("This conversation is about");
    // The session that made it is told too: its new conversation knows nothing of what it made.
    await documents.noteConversationChanged("a");
    expect(await told(documents, "a")).toContain(`File: ${file}`);
  });

  // Two conversations about one document: what one's agent is writing is not the user's edit.
  it("tells a change another conversation's agent is making as one made elsewhere, not as the user's", async () => {
    const id = await make();
    await documents.open(id, "b");
    await told(documents, "b");
    working.add("b");
    await writeFile(file, "# Plan\n\nb is writing\n");
    const context = await told(documents, "a");
    expect(context).toContain("changed outside this conversation");
    expect(context).not.toContain("the user edited");
    // And b's own turn, when it ends, is not told of it at all.
    working.delete("b");
    await documents.noteTurnEnded("b", "Rewrote it.");
    expect(await told(documents, "b")).toBe("");
  });

  it("credits a change found when a turn ends to the other conversation still writing, not to the one that stopped", async () => {
    const id = await make();
    await documents.open(id, "b");
    await told(documents, "b");
    working.add("b");
    await writeFile(file, "# Plan\n\nb is writing\n");
    await documents.noteTurnEnded("a", "It has one section.");
    // a only answered: its note does not replace the one from the turn that made the document.
    expect((await documents.list())[0]?.note).toBe("Request: a plan. Done: first draft.");
    expect(await told(documents, "a")).toContain("changed outside this conversation");
    working.delete("b");
    await documents.noteTurnEnded("b", "Rewrote it.");
    expect(await told(documents, "b")).toBe("");
    expect((await documents.list())[0]?.note).toBe("Rewrote it.");
  });

  it("credits a change found when a turn ends to no conversation in particular when several others are writing", async () => {
    const id = await make();
    await documents.open(id, "b");
    await documents.open(id, "c");
    working.add("b");
    working.add("c");
    await writeFile(file, "# Plan\n\nb or c is writing\n");
    await documents.noteTurnEnded("a", "It has one section.");
    const newest = (await createDocumentStore(path.join(root, "store")).get(id))?.versions.at(-1);
    expect(newest).toMatchObject({ n: 2, by: "agent" });
    expect(newest?.session).toBeUndefined();
    expect((await documents.list())[0]?.note).toBe("Request: a plan. Done: first draft.");
    expect(await told(documents, "a")).toContain("changed outside this conversation");
  });

  it("still tells a conversation of a version another one made while its own turn ran", async () => {
    const id = await make();
    await documents.open(id, "b");
    await told(documents, "b");
    await writeFile(file, "# Plan\n\nrewritten by a\n");
    await documents.noteTurnEnded("a", "Rewrote it.");
    await documents.noteTurnEnded("b", "It has one section.");
    expect(await told(documents, "b")).toContain("changed outside this conversation");
    expect((await documents.list())[0]?.note).toBe("Rewrote it.");
  });

  it("does not take what a conversation's own agent is writing for the user's when the document is opened in it", async () => {
    const id = await make();
    working.add("a");
    await writeFile(file, "# Plan\n\na is writing\n");
    await documents.open(id, "a");
    working.delete("a");
    await documents.noteTurnEnded("a", "Rewrote it.");
    expect(await told(documents, "a")).toBe("");
  });

  // A document's view names its file from the workspace: `docs/design.md` is not `artifacts/docs/design.md`.
  it("does not take a save of a file outside the artifacts for one of the document of the same name inside them", async () => {
    const inside = "artifacts/docs/design.md";
    await mkdir(path.join(workspace, "artifacts/docs"), { recursive: true });
    await mkdir(path.join(workspace, "docs"), { recursive: true });
    await writeFile(path.join(workspace, inside), "# Design\n");
    await writeFile(path.join(workspace, "docs/design.md"), "# The user's own\n");
    await documents.noteToolResult("a", shown(inside), true);
    await documents.noteTurnEnded("a", "Made it.");
    await writeFile(path.join(workspace, inside), "# Design\n\nthe agent, half way\n");
    await documents.noteUserSave([{ name: "docs/design.md", deck: false }]);
    await documents.noteTurnEnded("a", "Went on.");
    expect(await told(documents, "a")).toBe("");
  });

  it("reads a save's file name as one file, not as two it could be", async () => {
    await make();
    const twin = path.join(workspace, "artifacts", REL);
    await mkdir(path.dirname(twin), { recursive: true });
    await writeFile(twin, "# Twin\n");
    await documents.noteToolResult("a", shown(`artifacts/${REL}`), true);
    await documents.noteTurnEnded("a", "Made the twin.");
    await writeFile(twin, "# Twin\n\nthe agent, half way\n");
    await writeFile(file, "# Plan\n\nby hand\n");
    await documents.noteUserSave([{ name: REL, deck: false }]);
    await documents.noteTurnEnded("a", "Went on.");
    const context = await told(documents, "a");
    expect(context).toContain("+3: by hand");
    expect(context).not.toContain("Twin");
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

  it("keeps the copies of earlier versions when a revision moves the document to a file of another extension", async () => {
    const id = await make();
    const second = "artifacts/documents/2026/11/plan-def.markdown";
    await writeFile(path.join(workspace, second), "# Plan\n\nrewritten\n");
    await documents.noteToolResult("a", shown(second), true);
    await documents.noteTurnEnded("a");
    expect((await readdir(path.join(root, "store", id, "versions"))).sort()).toEqual(["1.md", "2.markdown"]);
    // A conversation opened from it now is pointed at the copy of the version before the newest.
    await documents.open(id, "b");
    expect(await told(documents, "b")).toContain(path.join(root, "store", id, "versions", "1.md"));
  });

  it("keeps one copy of a version when the document moves to another extension without changing", async () => {
    const id = await make();
    const second = "artifacts/documents/2026/11/plan-def.markdown";
    await writeFile(path.join(workspace, second), "# Plan\n\nfirst\n");
    await documents.noteToolResult("a", shown(second), true);
    expect((await documents.list())[0]?.versions).toBe(1);
    expect(await readdir(path.join(root, "store", id, "versions"))).toEqual(["1.markdown"]);
  });

  // The store is the host's, and a card names its file from the workspace it was made in.
  it("is not listed, opened or told about by a server started on another workspace", async () => {
    const id = await make();
    const elsewhere = restarted(path.join(root, "other-ws"));
    expect(await elsewhere.list()).toEqual([]);
    expect(await elsewhere.open(id, "b")).toBeNull();
    expect(await told(elsewhere, "a")).toBe("");
    expect((await restarted().list()).map((row) => row.id)).toEqual([id]);
  });

  it("leaves no half-written record behind a save", async () => {
    const id = await make();
    expect((await readdir(path.join(root, "store", id))).sort()).toEqual(["doc.json", "versions"]);
  });

  // Its pane would go on showing, and saving, the file the document left.
  it("puts the new file in the pane of every other conversation about a document that moved", async () => {
    const id = await make();
    await documents.open(id, "b");
    const second = "artifacts/documents/2026/11/plan-def.md";
    await writeFile(path.join(workspace, second), "# Plan\n\nrewritten\n");
    await documents.noteToolResult("a", shown(second), true);
    expect(shownCards).toEqual([["b", second]]);
    // And its agent is told where the document is now: it knew the file the document left.
    expect(await told(documents, "b")).toContain(`File: ${path.join(workspace, second)}`);
    // Presented again from the same file, nothing has moved.
    await documents.noteToolResult("a", shown(second), true);
    expect(shownCards).toHaveLength(1);
  });

  it("tells the other conversations where a document moved to even when its content did not change", async () => {
    const id = await make();
    await documents.open(id, "b");
    await told(documents, "b");
    const second = "artifacts/documents/2026/11/plan-same.md";
    await writeFile(path.join(workspace, second), "# Plan\n\nfirst\n");
    await documents.noteToolResult("a", shown(second), true);
    expect((await documents.list())[0]?.versions).toBe(1);
    expect(await told(documents, "b")).toContain(`File: ${path.join(workspace, second)}`);
    expect(await told(documents, "a")).toBe("");
  });

  // A delivery prepared while the document was at its old file speaks of that file, not of the new one.
  it.each([
    ["without changing", "# Plan\n\nfirst\n"],
    ["with a change", "# Plan\n\nrewritten\n"],
  ])("still tells a conversation where a document moved to %s when a message prepared before the move is delivered after it", async (_, content) => {
    const id = await make();
    await documents.open(id, "b");
    const prepared = await documents.contextForPrompt("b");
    expect(prepared.text).toContain(`File: ${file}`);
    const second = "artifacts/documents/2026/11/plan-moved.md";
    await writeFile(path.join(workspace, second), content);
    await documents.noteToolResult("a", shown(second), true);
    await prepared.delivered();
    expect(await told(documents, "b")).toContain(`File: ${path.join(workspace, second)}`);
  });

  it("counts as told a message delivered when the document stayed at its file", async () => {
    const id = await make();
    await documents.open(id, "b");
    const prepared = await documents.contextForPrompt("b");
    await documents.noteToolResult("a", shown(), true);
    await prepared.delivered();
    expect(await told(documents, "b")).toBe("");
  });

  it("is still there, with what each conversation has been told, after the server restarts", async () => {
    const id = await make();
    await documents.open(id, "b");
    await told(documents, "b");
    documents = restarted();
    expect((await documents.list()).map((row) => row.sessions)).toEqual([["b", "a"]]);
    expect(await told(documents, "b")).toBe("");
  });
});

describe("taking a document off the list", () => {
  const storeDirs = () => readdir(path.join(root, "store")).catch(() => []);

  it("forgets its record and versions, and leaves the file where it is", async () => {
    const id = await make();
    expect(await documents.remove(id)).toBe(true);
    expect(await documents.list()).toEqual([]);
    expect(await storeDirs()).toEqual([]);
    expect(await readdir(path.dirname(file))).toEqual([path.basename(file)]);
    // Forgotten on disk too: a restarted server does not list it.
    expect(await restarted().list()).toEqual([]);
  });

  it("answers false for an id it does not have, and for one that names a path", async () => {
    const id = await make();
    expect(await documents.remove("nope")).toBe(false);
    expect(await documents.remove(`../${id}`)).toBe(false);
    expect(await documents.remove("..")).toBe(false);
    expect((await documents.list()).map((row) => row.id)).toEqual([id]);
  });

  // `../victim` from inside the store is a directory beside it: a record saying so must not be listed or removed.
  it("ignores a record whose id is not its directory's name, and removes nothing outside the store", async () => {
    const id = await make();
    const record = JSON.parse(await readFile(path.join(root, "store", id, "doc.json"), "utf8"));
    await mkdir(path.join(root, "store", "planted"), { recursive: true });
    await writeFile(path.join(root, "store", "planted", "doc.json"), JSON.stringify({ ...record, id: "../victim" }));
    await mkdir(path.join(root, "victim"));
    const fresh = restarted();
    expect((await fresh.list()).map((row) => row.id)).toEqual([id]);
    expect(await fresh.remove("../victim")).toBe(false);
    expect(await readdir(root)).toContain("victim");
  });

  it("refuses to save a record whose id would put it outside the store, and writes nothing there", async () => {
    const id = await make();
    const store = createDocumentStore(path.join(root, "store"));
    const doc = await store.get(id);
    if (!doc) throw new Error("no record");
    await expect(store.save({ ...doc, id: "../victim" })).rejects.toThrow("not a document id");
    expect(await readdir(root)).not.toContain("victim");
  });

  it("does not remove a document of another workspace", async () => {
    const id = await make();
    expect(await restarted(path.join(root, "other")).remove(id)).toBe(false);
    expect((await documents.list()).map((row) => row.id)).toEqual([id]);
  });

  it("is not brought back by a save that was already on its way", async () => {
    const id = await make();
    await writeFile(file, "# Plan\n\nedited\n");
    const saving = documents.noteUserSave([{ name: REL, deck: false }]);
    const removing = documents.remove(id);
    await Promise.all([saving, removing]);
    expect(await documents.list()).toEqual([]);
    expect(await storeDirs()).toEqual([]);
  });

  it("starts again as a new document when an agent presents the file afterwards", async () => {
    const id = await make();
    await documents.remove(id);
    await documents.noteToolResult("b", shown(), true);
    const rows = await documents.list();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).not.toBe(id);
    expect(rows[0]?.versions).toBe(1);
  });

  it("tells the conversations about it nothing more", async () => {
    const id = await make();
    await documents.open(id, "c");
    await documents.remove(id);
    await writeFile(file, "# Plan\n\nby hand\n");
    expect(await told(documents, "c")).toBe("");
  });
});

describe("going back to an earlier version", () => {
  const read = () => readFile(file, "utf8");
  /** The agent makes the document, ends its turn, and the agent writes a second version. */
  async function twoVersions(): Promise<string> {
    const id = await make();
    await writeFile(file, "# Plan\n\nsecond\n");
    await documents.noteToolResult("a", shown(), true);
    await documents.noteTurnEnded("a");
    return id;
  }

  it("lists the versions kept, newest first, with who made each", async () => {
    clock = 1000;
    const id = await twoVersions();
    expect(await documents.versions(id)).toEqual([
      { n: 2, at: 1000, by: "agent" },
      { n: 1, at: 1000, by: "agent" },
    ]);
    expect(await documents.versions("nope")).toBeNull();
  });

  it("writes the version back to the file as a new version of the user's, and tells the agent", async () => {
    const id = await twoVersions();
    expect(await documents.restore(id, 1)).toBe(3);
    expect(await read()).toBe("# Plan\n\nfirst\n");
    expect((await documents.versions(id))?.[0]).toMatchObject({ n: 3, by: "user" });
    const context = await told(documents, "a");
    expect(context).toContain("the user edited");
    expect(context).toContain("+3: first");
  });

  it("keeps what the file held as a version first, even a change of the user's nobody was told of", async () => {
    const id = await twoVersions();
    await writeFile(file, "# Plan\n\nmine\n");
    await documents.noteUserSave([{ name: REL, deck: false }]);
    await writeFile(file, "# Plan\n\nmine, more\n");
    expect(await documents.restore(id, 1)).toBe(4);
    expect(await read()).toBe("# Plan\n\nfirst\n");
    // The user's edit (version 3, folded to its latest state) can be gone back to.
    expect(await documents.restore(id, 3)).toBe(5);
    expect(await read()).toBe("# Plan\n\nmine, more\n");
  });

  // Too large to version: written over, it could not be gone back to.
  it("refuses to write over a file it cannot keep as a version, and leaves it as it is", async () => {
    const id = await twoVersions();
    const large = `# Plan\n\n${"x".repeat(21 * 1024 * 1024)}\n`;
    await writeFile(file, large);
    await expect(documents.restore(id, 1)).rejects.toThrow("could not be kept as a version");
    expect(await read()).toHaveLength(large.length);
    expect((await documents.versions(id))?.length).toBe(2);
  });

  it("answers null for a version it does not have, even beside a file it could not keep", async () => {
    const id = await twoVersions();
    await writeFile(file, `# Plan\n\n${"x".repeat(21 * 1024 * 1024)}\n`);
    expect(await documents.restore(id, 9)).toBeNull();
  });

  // An agent or an editor writing while the file is recorded: its change must not vanish under the restore.
  it("refuses to write over a change made while the file was being recorded", async () => {
    const id = await twoVersions();
    await writeFile(file, "# Plan\n\nmine\n");
    const store = createDocumentStore(path.join(root, "store"));
    const armed = { once: true };
    const racing = createOfficeDocuments({
      store: {
        ...store,
        save: async (doc, body) => {
          await store.save(doc, body);
          if (armed.once) {
            armed.once = false;
            await writeFile(file, "# Plan\n\nwritten meanwhile\n");
          }
        },
      },
      workspace,
      replyOf: async () => null,
    });
    await expect(racing.restore(id, 1)).rejects.toThrow("changed while it was being restored");
    expect(await read()).toBe("# Plan\n\nwritten meanwhile\n");
  });

  it("restores the oldest version kept even when recording the file pushes its copy out", async () => {
    const id = await make();
    for (const at of Array.from({ length: MAX_VERSIONS - 1 }, (_unused, index) => index + 2)) {
      await writeFile(file, `# Plan\n\nv${at}\n`);
      await documents.noteToolResult("a", shown(), true);
    }
    const oldest = (await documents.versions(id))?.at(-1)?.n;
    expect((await documents.versions(id))?.length).toBe(MAX_VERSIONS);
    await writeFile(file, "# Plan\n\nby hand\n");
    expect(await documents.restore(id, oldest ?? 0)).not.toBeNull();
    expect(await read()).toBe("# Plan\n\nfirst\n");
  });

  it("writes the version back to a file that is gone", async () => {
    const id = await twoVersions();
    await rm(file);
    expect(await documents.restore(id, 1)).toBe(3);
    expect(await read()).toBe("# Plan\n\nfirst\n");
  });

  it("changes nothing for the version the file already holds", async () => {
    const id = await twoVersions();
    expect(await documents.restore(id, 2)).toBe(2);
    expect((await documents.versions(id))?.length).toBe(2);
  });

  it("answers null for a version or a document it does not have, and leaves the file alone", async () => {
    const id = await twoVersions();
    expect(await documents.restore(id, 9)).toBeNull();
    expect(await documents.restore("nope", 1)).toBeNull();
    expect(await restarted(path.join(root, "other")).restore(id, 1)).toBeNull();
    expect(await read()).toBe("# Plan\n\nsecond\n");
  });
});

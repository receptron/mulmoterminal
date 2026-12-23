import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref, watch, type EffectScope } from "vue";
import { bindOfficeGrid } from "../../../src/composables/officeChats";
import { startOfficeRequest, useOfficeDocuments } from "../../../src/composables/officeDocuments";
import { forgetOpenedIn, officeOpenedIn } from "../../../src/composables/officeOpenedIn";
import { heldChatDraft, holdChatDraft, resetChatDrafts } from "../../../src/composables/chatDrafts";
import { MAX_TERMINALS, closeCell, setSession, type Cell, type GridState } from "../../../src/components/gridTabs";
import type { OfficeDocumentRow } from "../../../common/officeDocuments";

const WORKSPACE = "/home/me/mulmoclaude";
const cell = (uid: number, session: string | null, cwd = WORKSPACE): Cell => ({ uid, id: `test-cell-${uid}`, session, cwd });
const doc = (sessions: string[] = []): OfficeDocumentRow => ({
  id: "d1",
  title: "Plan",
  kind: "document",
  updatedAt: 1,
  versions: 1,
  note: null,
  notes: [],
  sessions,
});

let scope: EffectScope;
let posts: { url: string; body: unknown }[];
/** The sessions the server says have a transcript, i.e. something has been said in them. */
let written: string[];
/** What the server says of the document's conversations; null for a server that does not say. */
let about: { open: string | null; closed: string[] } | null;
/** The sessions another window holds. */
let heldElsewhere: string[];
/** Whether asking who holds a session fails. */
let occupancyFails: boolean;
/** The ids the server says sessions run under, when not their own. */
let runningKeys: Record<string, string>;
/** The cells closed through the grid, which ends their session too. */
let closedByGrid: number[];
/** Held back until this settles: what the server says of who holds a session. */
let occupancyGate: Promise<void> | null;
/** The request held back until it is let go, by a part of its address. */
let heldRequest: { url: string; until: Promise<void> } | null;
/** What the server lists as the documents, and whether that read fails. */
let listedDocuments: OfficeDocumentRow[];
let documentsFail: boolean;
/** Whether the server refuses to open a document in a conversation. */
let openFails: boolean;
let openAnswer: object; // what the server says besides that an open went well

function setup(cells: Cell[], expanded: number | null, rows: OfficeDocumentRow[] = [doc()]) {
  const state = ref<GridState>({ cells, nextUid: cells.length + 1, page: 0, expanded, sortMode: "manual" });
  scope = effectScope();
  const workspace = ref<string | null>(WORKSPACE);
  scope.run(() =>
    bindOfficeGrid(state, workspace, (uid) => {
      // The grid's own close: the session is ended, then the cell is taken out.
      closedByGrid.push(uid);
      state.value = closeCell(state.value, uid);
    }),
  );
  const documents = useOfficeDocuments();
  documents.documents.value = rows;
  documents.status.value = "ready";
  return { state, documents, workspace };
}

function answerFor(url: string, occupied: string | undefined): unknown {
  if (occupied) return { id: occupied, attached: heldElsewhere.includes(occupied), runningKey: runningKeys[occupied] ?? null };
  if (url.endsWith("/conversations") && about) return about;
  if (url.includes("/api/office/documents")) return { documents: listedDocuments };
  return { sessions: written.map((id) => ({ id, title: "t", mtime: 1 })), cwd: WORKSPACE };
}

beforeEach(() => {
  posts = [];
  written = [];
  about = null;
  heldElsewhere = [];
  runningKeys = {};
  occupancyFails = false;
  closedByGrid = [];
  occupancyGate = null;
  heldRequest = null;
  listedDocuments = [doc()];
  documentsFail = false;
  openFails = false;
  openAnswer = {};
  forgetOpenedIn();
  resetChatDrafts();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST") {
        posts.push({ url, body: JSON.parse(String(init.body)) });
        if (openFails && url.endsWith("/open")) return new Response("no", { status: 500 });
        return new Response(JSON.stringify({ ok: true, ...openAnswer }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url.includes("/occupancy")) await occupancyGate;
      if (heldRequest && url.includes(heldRequest.url)) await heldRequest.until;
      if (occupancyFails && url.includes("/occupancy")) return new Response("no", { status: 500 });
      if (documentsFail && url.endsWith("/api/office/documents")) return new Response("no", { status: 500 });
      const occupied = /\/api\/sessions\/occupancy\?id=(.+)$/.exec(url)?.[1];
      const body = answerFor(url, occupied);
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
});

afterEach(() => {
  scope.stop();
  vi.unstubAllGlobals();
});

describe("opening a document", () => {
  // One conversation can have made several documents; the pane has to be shown the one chosen.
  it("shows the conversation already on screen for it, puts the document in its pane, and starts nothing", async () => {
    const { state, documents } = setup([cell(1, "s1"), cell(2, "s2")], 1, [doc(["s2"])]);
    expect(await documents.open(doc(["s2"]))).toBe("shown");
    expect(state.value.expanded).toBe(2);
    expect(state.value.cells).toHaveLength(2);
    expect(posts).toEqual([{ url: "/api/office/documents/d1/open", body: { sessionId: "s2" } }]);
  });

  // The document tabs are named after what was opened where (officeDocumentTabs.ts).
  it("remembers which conversation it was opened in, and only once the server has opened it", async () => {
    const { documents } = setup([cell(1, "s1"), cell(2, "s2")], 1, [doc(["s2"])]);
    expect(await documents.open(doc(["s2"]))).toBe("shown");
    expect(officeOpenedIn().get("s2")?.has("d1")).toBe(true);
    forgetOpenedIn();
    openFails = true;
    expect(await documents.open(doc(["s2"]))).toBe("failed");
    expect(officeOpenedIn().get("s2")).toBeUndefined();
  });

  it.each([{}, { shownAt: "42" }])("notes the time of the answer when the server does not say: %o", async (answer) => {
    openAnswer = answer;
    const before = Date.now();
    const { documents } = setup([cell(1, "s1")], 1);
    await documents.open(doc(["s1"]));
    expect(officeOpenedIn().get("s1")?.get("d1")).toBeGreaterThanOrEqual(before);
  });

  // A Codex cell in the workspace can present a document too; office mode has no chat for it.
  it("does not show a cell office mode cannot draw as a chat, and starts a conversation instead", async () => {
    const codex: Cell = { ...cell(2, "s2"), agent: "codex" };
    written = ["s1"];
    const { state, documents } = setup([cell(1, "s1"), codex], 1, [doc(["s2"])]);
    const opening = documents.open(doc(["s2"]));
    await vi.waitFor(() => expect(state.value.cells).toHaveLength(3));
    expect(state.value.expanded).not.toBe(2);
    state.value = setSession(state.value, state.value.expanded ?? -1, "s-new");
    expect(await opening).toBe("opened");
    expect(posts).toEqual([{ url: "/api/office/documents/d1/open", body: { sessionId: "s-new" } }]);
  });

  it("uses the conversation on screen when nothing has been said in it", async () => {
    const { state, documents } = setup([cell(1, "s1")], 1);
    expect(await documents.open(doc())).toBe("opened");
    expect(state.value.cells).toHaveLength(1);
    expect(posts).toEqual([{ url: "/api/office/documents/d1/open", body: { sessionId: "s1" } }]);
  });

  it("starts a new conversation when the one on screen has been used, and opens the document in it once it has a session", async () => {
    written = ["s1"];
    const { state, documents } = setup([cell(1, "s1")], 1);
    const opening = documents.open(doc());
    await vi.waitFor(() => expect(state.value.cells).toHaveLength(2));
    const uid = state.value.expanded;
    expect(uid).not.toBe(1);
    expect(posts).toEqual([]);
    state.value = setSession(state.value, uid ?? -1, "s-new");
    await nextTick();
    expect(await opening).toBe("opened");
    expect(posts).toEqual([{ url: "/api/office/documents/d1/open", body: { sessionId: "s-new" } }]);
  });

  // The new conversation was started in the workspace the document belongs to; once the workspace
  // changes, that is not the conversation on screen any more.
  it("does not open the document when the workspace changes while the new conversation starts", async () => {
    written = ["s1"];
    const { state, documents, workspace } = setup([cell(1, "s1")], 1);
    const opening = documents.open(doc());
    await vi.waitFor(() => expect(state.value.cells).toHaveLength(2));
    workspace.value = "/home/me/other";
    state.value = setSession(state.value, state.value.expanded ?? -1, "s-new");
    await nextTick();
    expect(await opening).toBe("failed");
    expect(posts).toEqual([]);
  });

  it("does not reuse a conversation that is already about another document", async () => {
    const other = { ...doc(["s1"]), id: "d2" };
    const { state, documents } = setup([cell(1, "s1")], 1, [doc(), other]);
    const opening = documents.open(doc());
    await vi.waitFor(() => expect(state.value.cells).toHaveLength(2));
    state.value = setSession(state.value, state.value.expanded ?? -1, "s-new");
    expect(await opening).toBe("opened");
    expect(posts[0]?.body).toEqual({ sessionId: "s-new" });
  });

  it("says the grid is full rather than starting one more", async () => {
    written = Array.from({ length: MAX_TERMINALS }, (_, n) => `s${n + 1}`);
    const cells = written.map((session, n) => cell(n + 1, session));
    const { state, documents } = setup(cells, 1);
    expect(await documents.open(doc())).toBe("full");
    expect(state.value.cells).toHaveLength(MAX_TERMINALS);
    expect(posts).toEqual([]);
  });
});

// Two cells of one session take it from each other (#4241).
describe("opening a document whose last conversation has a cell", () => {
  const openWhileAsked = async (here: Cell[], arriving: Cell | null, listed = ["s2"]) => {
    about = { open: "s2", closed: [] };
    let answer = (): void => undefined;
    occupancyGate = new Promise((resolve) => (answer = resolve));
    const { state, documents } = setup(here, 1, [doc(listed)]);
    const opening = documents.open(doc(listed));
    await vi.waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes("/occupancy"))).toBe(true));
    if (arriving) state.value = { ...state.value, cells: [...state.value.cells, arriving], nextUid: arriving.uid + 1 };
    answer();
    return { state, opening };
  };
  // The list of documents was read before the conversation was tied to this one, so only the server names it.
  it.each([
    ["held, by the cell itself", false],
    ["unreadable", true],
  ])("shows it whatever the server says of who holds it: %s", async (_name, unreadable) => {
    heldElsewhere = ["s2"];
    occupancyFails = unreadable;
    const { state, opening } = await openWhileAsked([cell(1, "s1")], cell(2, "s2"), []);
    expect(await opening).toBe("shown");
    expect(state.value.expanded).toBe(2);
    expect(state.value.cells).toHaveLength(2);
  });

  const cellsOf = (state: { value: GridState }, session: string): number[] =>
    state.value.cells.filter((each) => each.session === session && !each.remoteHost).map((each) => each.uid);

  it.each([
    ["free", null],
    ["held, by the cell itself", "s2"],
    ["free, and running under another id", null, "k2"],
  ])("shows the cell that appeared while the server was asked: %s", async (_name, heldBy, key = "s2") => {
    if (heldBy) heldElsewhere = [heldBy];
    if (key !== "s2") runningKeys = { s2: key };
    const { state, opening } = await openWhileAsked([cell(1, "s1")], cell(2, key));
    expect(await opening).toBe("shown");
    expect(state.value.expanded).toBe(2);
    expect(state.value.cells).toHaveLength(2);
    expect(posts).toEqual([{ url: "/api/office/documents/d1/open", body: { sessionId: key } }]);
  });

  // Not one of the office's own conversations (`isOfficeCell`), so a document does not pick it. The list of chats can.
  it.each<[string, Partial<Cell>]>([
    ["a custom agent's", { customAgent: "mine" }],
    ["one in another directory", { cwd: "/repo" }],
  ])("starts a new conversation when the cell is not one of the office's own: %s", async (_name, extra) => {
    written = ["s1"];
    const { state, opening } = await openWhileAsked([cell(1, "s1"), { ...cell(2, "s2"), ...extra }], null);
    await vi.waitFor(() => expect(state.value.cells).toHaveLength(3));
    expect(cellsOf(state, "s2")).toEqual([2]);
    state.value = setSession(state.value, state.value.expanded ?? -1, "s-new");
    expect(await opening).toBe("opened");
    expect(posts.map((each) => each.body)).toEqual([{ sessionId: "s-new" }]);
  });

  it("resumes it beside a remote cell of the same id, which is another conversation", async () => {
    const { state, opening } = await openWhileAsked([cell(1, "s1"), { ...cell(2, "s2"), remoteHost: "box" }], null);
    expect(await opening).toBe("opened");
    expect(cellsOf(state, "s2")).toEqual([state.value.expanded]);
  });
});

// Leaving the documents is how another conversation is chosen meanwhile (#4256).
describe("opening a document the user leaves before it is open", () => {
  /** Opens the document, and has the user choose the conversation in cell 2 while the request for `url` is out. */
  const leaveDuring = async (url: string, cells: Cell[], listed: string[]) => {
    let answer = (): void => undefined;
    heldRequest = { url, until: new Promise((resolve) => (answer = resolve)) };
    let wanted = true;
    const { state, documents } = setup(cells, 1, [doc(listed)]);
    const opening = documents.open(doc(listed), () => wanted);
    await vi.waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([asked]) => String(asked).includes(url))).toBe(true));
    state.value = { ...state.value, expanded: 2 };
    wanted = false;
    answer();
    return { state, opening };
  };
  const CHOSEN = [cell(1, "s1"), cell(2, "s-b")];

  it.each<[string, string, Cell[], string[], { open: string | null; closed: string[] }, string[]?]>([
    ["which conversations it has, one of them on screen", "/conversations", [...CHOSEN, cell(3, "s-doc")], ["s-doc"], { open: "s-doc", closed: [] }],
    ["which conversations it has, one of them closed", "/conversations", [...CHOSEN, cell(3, "s-old")], ["s-old"], { open: null, closed: ["s-old"] }],
    ["who holds its last one, which is free", "/occupancy", CHOSEN, ["s-doc"], { open: "s-doc", closed: [] }],
    ["who holds its last one, which has a cell", "/occupancy", [...CHOSEN, cell(3, "s-doc")], [], { open: "s-doc", closed: [] }],
    ["who holds its last one, with another about it on screen", "/occupancy", [...CHOSEN, cell(3, "s-c")], ["s-doc", "s-c"], { open: "s-doc", closed: [] }],
    ["whether anything was said in the one on screen, and nothing was", "/api/sessions", CHOSEN, [], { open: null, closed: [] }],
    ["whether anything was said in the one on screen, and it was", "/api/sessions", CHOSEN, [], { open: null, closed: [] }, ["s1"]],
  ])("leaves the chosen conversation on screen and changes nothing: asked %s", async (_name, url, cells, listed, says, said = []) => {
    about = says;
    written = said;
    const { state, opening } = await leaveDuring(url, cells, listed);
    expect(await Promise.race([opening, new Promise((resolve) => setTimeout(() => resolve("still opening"), 200))])).toBe("dropped");
    expect(state.value.expanded).toBe(2);
    expect(state.value.cells).toHaveLength(cells.length);
    expect(closedByGrid).toEqual([]);
    expect(posts).toEqual([]);
  });

  it("opens it in the conversation just resumed for it", async () => {
    about = { open: "s-doc", closed: [] };
    const { state, documents } = setup(CHOSEN, 1, [doc(["s-doc"])]);
    expect(await documents.open(doc(["s-doc"]), () => state.value.cells.length === CHOSEN.length)).toBe("opened");
    expect(posts).toEqual([{ url: "/api/office/documents/d1/open", body: { sessionId: "s-doc" } }]);
  });

  it("ends as failed when the workspace has changed too", async () => {
    const { documents, workspace } = setup(CHOSEN, 1);
    let answer = (): void => undefined;
    heldRequest = { url: "/conversations", until: new Promise((resolve) => (answer = resolve)) };
    const opening = documents.open(doc(), () => false);
    workspace.value = "/home/me/other";
    answer();
    expect(await opening).toBe("failed");
    expect(posts).toEqual([]);
  });

  it("does not open it in a conversation resumed for it once the workspace has changed", async () => {
    about = { open: "s-doc", closed: [] };
    const { state, documents, workspace } = setup(CHOSEN, 1, [doc(["s-doc"])]);
    scope.run(() => watch(state, () => (workspace.value = "/home/me/other"), { flush: "sync" }));
    expect(await documents.open(doc(["s-doc"]))).toBe("failed");
    expect(state.value.cells).toHaveLength(CHOSEN.length + 1);
    expect(posts).toEqual([]);
  });

  // A conversation started for the document would otherwise be left empty, and about nothing.
  it("opens it in the conversation already started for it, without taking the screen", async () => {
    written = ["s1"];
    let wanted = true;
    const { state, documents } = setup(CHOSEN, 1);
    const opening = documents.open(doc(), () => wanted);
    await vi.waitFor(() => expect(state.value.cells).toHaveLength(3));
    const started = state.value.expanded ?? -1;
    state.value = { ...state.value, expanded: 2 };
    wanted = false;
    state.value = setSession(state.value, started, "s-new");
    expect(await opening).toBe("opened");
    expect(state.value.expanded).toBe(2);
    expect(posts).toEqual([{ url: "/api/office/documents/d1/open", body: { sessionId: "s-new" } }]);
  });
});

describe("asking for something new", () => {
  it("stays in the conversation on screen when nothing has been said in it", async () => {
    const { state, documents } = setup([cell(1, "s1")], 1);
    await documents.startNew();
    expect(state.value.cells).toHaveLength(1);
    expect(state.value.expanded).toBe(1);
  });

  it("starts a new conversation, enlarged, when the one on screen has been used", async () => {
    written = ["s1"];
    const { state, documents } = setup([cell(1, "s1")], 1);
    await documents.startNew();
    expect(state.value.cells).toHaveLength(2);
    expect(state.value.expanded).not.toBe(1);
    expect(posts).toEqual([]);
  });

  it("starts a new one rather than write into a conversation that is about a document", async () => {
    const { state, documents } = setup([cell(1, "s1")], 1, [doc(["s1"])]);
    await documents.startNew();
    expect(state.value.cells).toHaveLength(2);
  });

  it("stays in the conversation on screen while it is still starting, with no session yet", async () => {
    // A cell that is starting: placed to start by itself, and not yet told its session.
    const { state, documents } = setup([{ ...cell(1, null), autoStart: true }], 1);
    await documents.startNew();
    expect(state.value.cells).toHaveLength(1);
    expect(state.value.expanded).toBe(1);
  });

  // The list of conversations is read first: by the time it answers the user may be at the terminals.
  it("starts nothing once it is no longer wanted", async () => {
    written = ["s1"];
    const { state, documents } = setup([cell(1, "s1")], 1);
    await documents.startNew(() => false);
    expect(state.value.cells).toHaveLength(1);
    expect(state.value.expanded).toBe(1);
  });

  it("starts nothing when the grid is full", async () => {
    written = Array.from({ length: MAX_TERMINALS }, (_, n) => `s${n + 1}`);
    const { state, documents } = setup(
      written.map((session, n) => cell(n + 1, session)),
      1,
    );
    await documents.startNew();
    expect(state.value.cells).toHaveLength(MAX_TERMINALS);
    expect(state.value.expanded).toBe(1);
  });
});

describe("starting from an example", () => {
  const ASK = "Write the minutes of a meeting.";

  it("puts the request in the box of the conversation on screen when nothing has been said in it", async () => {
    const { state, documents } = setup([cell(1, "s1")], 1);
    expect(await documents.startRequest(ASK)).toBe("ready");
    expect(state.value.cells).toHaveLength(1);
    expect(heldChatDraft("s1")).toBe(ASK);
  });

  it("starts a new conversation when the one on screen has been used, and fills its box once it has a session", async () => {
    written = ["s1"];
    const { state, documents } = setup([cell(1, "s1")], 1);
    expect(await documents.startRequest(ASK)).toBe("ready");
    expect(state.value.cells).toHaveLength(2);
    const uid = state.value.expanded;
    expect(uid).not.toBe(1);
    expect(heldChatDraft("s1")).toBe("");
    state.value = setSession(state.value, uid ?? 0, "s2");
    await nextTick();
    await Promise.resolve();
    expect(heldChatDraft("s2")).toBe(ASK);
  });

  it("starts a new one rather than write over what is in the box of the one on screen", async () => {
    const { state, documents } = setup([cell(1, "s1")], 1);
    holdChatDraft("s1", "half a thought");
    expect(await documents.startRequest(ASK)).toBe("ready");
    expect(state.value.cells).toHaveLength(2);
    expect(heldChatDraft("s1")).toBe("half a thought");
  });

  it("starts a new one rather than write into a conversation that is about a document", async () => {
    const { state, documents } = setup([cell(1, "s1")], 1, [doc(["s1"])]);
    await documents.startRequest(ASK);
    expect(state.value.cells).toHaveLength(2);
    expect(heldChatDraft("s1")).toBe("");
  });

  it("waits for the conversation on screen that is still starting, and fills its box", async () => {
    const { state, documents } = setup([{ ...cell(1, null), autoStart: true }], 1);
    expect(await documents.startRequest(ASK)).toBe("ready");
    expect(state.value.cells).toHaveLength(1);
    state.value = setSession(state.value, 1, "s1");
    await nextTick();
    await Promise.resolve();
    expect(heldChatDraft("s1")).toBe(ASK);
  });

  it("fills the box with the example chosen last when two are chosen before the session comes", async () => {
    const { state, documents } = setup([{ ...cell(1, null), autoStart: true }], 1);
    expect(await documents.startRequest(ASK)).toBe("ready");
    expect(await documents.startRequest("Write a report.")).toBe("ready");
    expect(state.value.cells).toHaveLength(1);
    state.value = setSession(state.value, 1, "s1");
    await nextTick();
    await Promise.resolve();
    expect(heldChatDraft("s1")).toBe("Write a report.");
  });

  // The list on screen is empty while it loads and after it failed: it says nothing about s1.
  it("reads the documents itself while its own list is still loading", async () => {
    listedDocuments = [doc(["s1"])];
    const { state, documents } = setup([cell(1, "s1")], 1, []);
    documents.status.value = "loading";
    expect(await documents.startRequest(ASK)).toBe("ready");
    expect(state.value.cells).toHaveLength(2);
    expect(heldChatDraft("s1")).toBe("");
  });

  it("reuses nothing when its own list failed and the documents still cannot be read", async () => {
    documentsFail = true;
    const { state, documents } = setup([cell(1, "s1")], 1, []);
    documents.status.value = "failed";
    expect(await documents.startRequest(ASK)).toBe("ready");
    expect(state.value.cells).toHaveLength(2);
    expect(heldChatDraft("s1")).toBe("");
  });

  it("says the grid is full rather than put the request in a conversation that has been used", async () => {
    written = Array.from({ length: MAX_TERMINALS }, (_, n) => `s${n + 1}`);
    const { state, documents } = setup(
      written.map((session, n) => cell(n + 1, session)),
      1,
    );
    expect(await documents.startRequest(ASK)).toBe("full");
    expect(state.value.cells).toHaveLength(MAX_TERMINALS);
    expect(heldChatDraft("s1")).toBe("");
  });

  it("starts nothing once it is no longer wanted", async () => {
    const { state, documents } = setup([cell(1, "s1")], 1);
    expect(await documents.startRequest(ASK, () => false)).toBe("dropped");
    expect(state.value.cells).toHaveLength(1);
    expect(heldChatDraft("s1")).toBe("");
  });

  // From the collections, where the list of documents is not on screen.
  it("reads the documents itself when it is not given them", async () => {
    listedDocuments = [doc(["s1"])];
    const { state } = setup([cell(1, "s1")], 1);
    expect(await startOfficeRequest(ASK)).toBe("ready");
    expect(state.value.cells).toHaveLength(2);
    expect(heldChatDraft("s1")).toBe("");
  });

  it("reuses nothing when the documents cannot be read", async () => {
    documentsFail = true;
    const { state } = setup([cell(1, "s1")], 1);
    expect(await startOfficeRequest(ASK)).toBe("ready");
    expect(state.value.cells).toHaveLength(2);
    expect(heldChatDraft("s1")).toBe("");
  });
});

describe("the list", () => {
  it("is read from the server", async () => {
    const { documents } = setup([cell(1, "s1")], 1, []);
    await documents.load();
    expect(documents.status.value).toBe("ready");
    expect(documents.documents.value.map((row) => row.title)).toEqual(["Plan"]);
  });
});

describe("taking a document off the list", () => {
  const answering = (status: number) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        posts.push({ url: `${init?.method ?? "GET"} ${String(input)}`, body: null });
        return new Response(JSON.stringify({ ok: status === 200 }), { status, headers: { "content-type": "application/json" } });
      }),
    );

  it("asks the server to remove it and drops it from the list", async () => {
    answering(200);
    const { documents } = setup([], null, [doc(), { ...doc(), id: "d2" }]);
    expect(await documents.remove(doc())).toBe(true);
    expect(posts.map((each) => each.url)).toEqual(["DELETE /api/office/documents/d1"]);
    expect(documents.documents.value.map((row) => row.id)).toEqual(["d2"]);
  });

  it("drops a document the server no longer has", async () => {
    answering(404);
    const { documents } = setup([], null);
    expect(await documents.remove(doc())).toBe(true);
    expect(documents.documents.value).toEqual([]);
  });

  it("keeps it listed when the server could not remove it", async () => {
    answering(500);
    const { documents } = setup([], null);
    expect(await documents.remove(doc())).toBe(false);
    expect(documents.documents.value).toHaveLength(1);
  });

  it("keeps it listed when the server cannot be reached", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("offline"))),
    );
    const { documents } = setup([], null);
    expect(await documents.remove(doc())).toBe(false);
    expect(documents.documents.value).toHaveLength(1);
  });
});

describe("a document's versions", () => {
  it("reads them, newest first as the server sends them", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ versions: [{ n: 2, at: 5, by: "user" }, { n: 1, at: 1, by: "agent" }, { n: "x" }] }), { status: 200 })),
    );
    const { documents } = setup([], null);
    expect(await documents.versions(doc())).toEqual([
      { n: 2, at: 5, by: "user" },
      { n: 1, at: 1, by: "agent" },
    ]);
  });

  it("answers null when they cannot be read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 404 })),
    );
    const { documents } = setup([], null);
    expect(await documents.versions(doc())).toBeNull();
  });

  it("restores one through the server and reads the list again", async () => {
    const { documents } = setup([], null, []);
    expect(await documents.restore(doc(), 1)).toBe(true);
    expect(posts.map((each) => each.url)).toEqual(["/api/office/documents/d1/versions/1/restore"]);
    expect(documents.documents.value.map((row) => row.id)).toEqual(["d1"]);
  });
});

describe("opening a document whose conversation is not on screen", () => {
  it("goes back to the conversation that is still open, in a cell of its own", async () => {
    written = ["s1", "s-doc"];
    about = { open: "s-doc", closed: [] };
    const { state, documents } = setup([cell(1, "s1")], 1, [doc(["s-doc"])]);
    expect(await documents.open(doc(["s-doc"]))).toBe("opened");
    expect(state.value.cells.map((each) => each.session)).toEqual(["s1", "s-doc"]);
    expect(state.value.cells.find((each) => each.uid === state.value.expanded)?.session).toBe("s-doc");
    expect(posts).toEqual([{ url: "/api/office/documents/d1/open", body: { sessionId: "s-doc" } }]);
  });

  it("goes back to it rather than to an unused conversation opened from the document earlier", async () => {
    written = ["s-doc"];
    about = { open: "s-doc", closed: [] };
    const { state, documents } = setup([cell(1, "s-empty")], 1, [doc(["s-empty", "s-doc"])]);
    expect(await documents.open(doc(["s-empty", "s-doc"]))).toBe("opened");
    expect(state.value.cells.find((each) => each.uid === state.value.expanded)?.session).toBe("s-doc");
  });

  it("starts a new conversation once the old one is closed, and takes its cell off the screen", async () => {
    written = ["s-old"];
    about = { open: null, closed: ["s-old"] };
    const { state, documents } = setup([cell(1, "s-old")], 1, [doc(["s-old"])]);
    const opening = documents.open(doc(["s-old"]));
    await vi.waitFor(() => expect(state.value.cells.some((each) => each.session === null)).toBe(true));
    expect(state.value.cells.some((each) => each.session === "s-old")).toBe(false);
    // Through the grid's close, which lets the terminal's connection go: taken out of the state
    // alone it would stay attached, and could not be resumed from the list of chats.
    expect(closedByGrid).toEqual([1]);
    state.value = setSession(state.value, state.value.expanded ?? -1, "s-new");
    expect(await opening).toBe("opened");
    expect(posts).toEqual([{ url: "/api/office/documents/d1/open", body: { sessionId: "s-new" } }]);
  });

  it("starts a new conversation when another window holds the one that is open", async () => {
    written = ["s1", "s-doc"];
    about = { open: "s-doc", closed: [] };
    heldElsewhere = ["s-doc"];
    const { state, documents } = setup([cell(1, "s1")], 1, [doc(["s-doc"])]);
    const opening = documents.open(doc(["s-doc"]));
    await vi.waitFor(() => expect(state.value.cells).toHaveLength(2));
    expect(state.value.cells.some((each) => each.session === "s-doc")).toBe(false);
    state.value = setSession(state.value, state.value.expanded ?? -1, "s-new");
    expect(await opening).toBe("opened");
  });

  it("shows the open conversation when it is already on screen, and leaves the others alone", async () => {
    about = { open: "s2", closed: [] };
    const { state, documents } = setup([cell(1, "s1"), cell(2, "s2")], 1, [doc(["s1", "s2"])]);
    expect(await documents.open(doc(["s1", "s2"]))).toBe("shown");
    expect(state.value.expanded).toBe(2);
    expect(state.value.cells).toHaveLength(2);
  });

  it("opens nothing when the workspace changes while it is asked who holds the open conversation", async () => {
    about = { open: "s-doc", closed: [] };
    heldElsewhere = ["s-doc"];
    // An unused conversation about the document is on screen: it must not be shown the document either.
    const { state, documents, workspace } = setup([cell(1, "s-empty")], 1, [doc(["s-empty", "s-doc"])]);
    let answer = (): void => undefined;
    occupancyGate = new Promise((resolve) => (answer = resolve));
    const opening = documents.open(doc(["s-empty", "s-doc"]));
    await vi.waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes("/occupancy"))).toBe(true));
    workspace.value = "/home/me/other";
    answer();
    expect(await opening).toBe("failed");
    expect(posts).toEqual([]);
    expect(state.value.cells).toHaveLength(1);
  });

  it("resumes nothing when the workspace changes and the conversation is free", async () => {
    about = { open: "s-doc", closed: [] };
    let answer = (): void => undefined;
    occupancyGate = new Promise((resolve) => (answer = resolve));
    const { state, documents, workspace } = setup([cell(1, "s1")], 1, [doc(["s-doc"])]);
    const opening = documents.open(doc(["s-doc"]));
    await vi.waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes("/occupancy"))).toBe(true));
    workspace.value = "/home/me/other";
    answer();
    expect(await opening).toBe("failed");
    expect(state.value.cells).toHaveLength(1);
  });
});

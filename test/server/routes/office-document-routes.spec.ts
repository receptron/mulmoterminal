// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import express from "express";
import { jsonPost, routeCall } from "../../helpers/routeCall";
import {
  type CardPresenterDeps,
  HOOK_CONTEXT_ROUTE,
  mountOfficeDocumentRoutes,
  mountOfficeSaveWatch,
  presentCard,
  laterEachTime,
} from "../../../server/routes/office-document-routes.js";
import { OPENED_BY_USER } from "../../../common/officeDocuments.js";
import type { OfficeDocuments } from "../../../server/office/documents.js";
import { OFFICE_INTRO, resetOfficeIntro } from "../../../server/office/officeSessions.js";

const SESSION = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const CARD = { toolName: "presentDocument", data: { docPath: "artifacts/documents/a.md" } };

const delivered = vi.fn(async () => undefined);
const nothing = async () => ({ text: "", delivered: async () => undefined });

function serve(over: Partial<OfficeDocuments> = {}, allowed = true) {
  delivered.mockClear();
  const documents: OfficeDocuments = {
    list: vi.fn(async () => []),
    noteToolResult: vi.fn(async () => undefined),
    contextForPrompt: vi.fn(async () => ({ text: "about the plan", delivered })),
    noteTurnEnded: vi.fn(async () => undefined),
    noteUserSave: vi.fn(async () => undefined),
    noteConversationChanged: vi.fn(async () => undefined),
    open: vi.fn(async () => CARD),
    remove: vi.fn(async () => true),
    conversations: vi.fn(async () => ({ open: "s1", closed: ["s0"] })),
    versions: vi.fn(async () => [{ n: 2, at: 5, by: "user" as const }]),
    restore: vi.fn(async () => 3),
    ...over,
  };
  const stored = vi.fn<CardPresenterDeps["storeToolResult"]>(async () => true);
  const publish = vi.fn();
  const app = express();
  app.use(express.json());
  mountOfficeSaveWatch(app, documents);
  app.post("/api/plugin/:toolName", (_req, res) => res.json({ ok: true }));
  mountOfficeDocumentRoutes(app, { documents, isAllowedOrigin: () => allowed, storeToolResult: stored, publish, sessionChannel: (id) => `session:${id}` });
  return { call: routeCall(app), documents, stored, publish };
}

const hook = (event: string, session = SESSION) => ({
  ...jsonPost({ hook_event_name: event }),
  headers: { "content-type": "application/json", "x-mt-session": session },
});
const CROSS_SITE = { origin: "https://evil.example" };

describe("the hook that asks what to add to a message", () => {
  it("answers the session's context as plain text", async () => {
    const { call, documents } = serve();
    const res = await call(HOOK_CONTEXT_ROUTE, hook("UserPromptSubmit"));
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/plain");
    expect(res.text).toBe("about the plan");
    expect(documents.contextForPrompt).toHaveBeenCalledWith(SESSION);
    // Recorded as told only after the answer went out.
    await vi.waitFor(() => expect(delivered).toHaveBeenCalledTimes(1));
  });

  it.each([
    ["another event", hook("Stop")],
    ["a session id that is not one", hook("UserPromptSubmit", "../../etc")],
  ])("answers nothing for %s, and asks nothing", async (_name, init) => {
    const { call, documents } = serve();
    const res = await call(HOOK_CONTEXT_ROUTE, init);
    expect([res.status, res.text]).toEqual([200, ""]);
    expect(documents.contextForPrompt).not.toHaveBeenCalled();
  });

  it("answers nothing, not an error, when the documents cannot be read", async () => {
    const { call } = serve({ contextForPrompt: async () => Promise.reject(new Error("disk")) });
    const res = await call(HOOK_CONTEXT_ROUTE, hook("UserPromptSubmit"));
    expect([res.status, res.text]).toEqual([200, ""]);
  });
});

describe("a conversation shown in office mode", () => {
  const OFFICE = "4f2504e0-4f89-41d3-9a0c-0305e82c3302";

  it("is told how to work there with its first message, ahead of what its documents add, and once", async () => {
    const { call } = serve();
    expect((await call("/api/office/sessions", jsonPost({ sessionId: OFFICE }))).status).toBe(200);
    const first = (await call(HOOK_CONTEXT_ROUTE, hook("UserPromptSubmit", OFFICE))).text;
    expect(first.startsWith(OFFICE_INTRO)).toBe(true);
    expect(first.endsWith("\n\nabout the plan")).toBe(true);
    expect((await call(HOOK_CONTEXT_ROUTE, hook("UserPromptSubmit", OFFICE))).text).toBe("about the plan");
  });

  it("is told to make a document with the tool that saves it among the user's documents", () => {
    expect(OFFICE_INTRO).toContain("presentDocument");
    expect(OFFICE_INTRO).toContain("do not choose a folder");
  });

  it("is not told twice because the browser reported it twice", async () => {
    const { call } = serve({ contextForPrompt: nothing });
    const again = "5f2504e0-4f89-41d3-9a0c-0305e82c3303";
    await call("/api/office/sessions", jsonPost({ sessionId: again }));
    expect((await call(HOOK_CONTEXT_ROUTE, hook("UserPromptSubmit", again))).text).toBe(OFFICE_INTRO);
    await call("/api/office/sessions", jsonPost({ sessionId: again }));
    expect((await call(HOOK_CONTEXT_ROUTE, hook("UserPromptSubmit", again))).text).toBe("");
  });

  it("is told again after its session moved to another conversation", async () => {
    const { call } = serve({ contextForPrompt: nothing });
    const moved = "6f2504e0-4f89-41d3-9a0c-0305e82c3304";
    await call("/api/office/sessions", jsonPost({ sessionId: moved }));
    expect((await call(HOOK_CONTEXT_ROUTE, hook("UserPromptSubmit", moved))).text).toBe(OFFICE_INTRO);
    resetOfficeIntro(moved);
    expect((await call(HOOK_CONTEXT_ROUTE, hook("UserPromptSubmit", moved))).text).toBe(OFFICE_INTRO);
    // A session never shown in office mode is not made one by moving.
    resetOfficeIntro(SESSION);
    expect((await call(HOOK_CONTEXT_ROUTE, hook("UserPromptSubmit"))).text).toBe("");
  });

  // The hook answers after awaiting the documents; a `/clear` in that gap starts a conversation that
  // has not been told, and the answer going out afterwards was for the one before it.
  it("is told again after a move that lands while the hook is answering", async () => {
    const racing = "7f2504e0-4f89-41d3-9a0c-0305e82c3305";
    const { call } = serve({
      contextForPrompt: async () => {
        resetOfficeIntro(racing);
        return { text: "", delivered: async () => undefined };
      },
    });
    await call("/api/office/sessions", jsonPost({ sessionId: racing }));
    expect((await call(HOOK_CONTEXT_ROUTE, hook("UserPromptSubmit", racing))).text).toBe(OFFICE_INTRO);
    expect((await call(HOOK_CONTEXT_ROUTE, hook("UserPromptSubmit", racing))).text).toBe(OFFICE_INTRO);
  });

  it("leaves a session nobody reported as it was", async () => {
    const { call } = serve({ contextForPrompt: nothing });
    expect((await call(HOOK_CONTEXT_ROUTE, hook("UserPromptSubmit"))).text).toBe("");
  });

  it("refuses an id that is not one, and a page that may not drive this server", async () => {
    expect((await serve().call("/api/office/sessions", jsonPost({ sessionId: "x" }))).status).toBe(400);
    const cross = { ...jsonPost({ sessionId: OFFICE }), headers: { "content-type": "application/json", ...CROSS_SITE } };
    expect((await serve({}, false).call("/api/office/sessions", cross)).status).toBe(403);
  });
});

describe("the watch on a pane's save", () => {
  it("records a save a view sent, after the plugin route answered it", async () => {
    const { call, documents } = serve();
    expect((await call("/api/plugin/presentDocument", jsonPost({ kind: "saveDoc", path: "a.md", markdown: "x" }))).body).toEqual({ ok: true });
    await vi.waitFor(() => expect(documents.noteUserSave).toHaveBeenCalledWith([{ name: "a.md", deck: false }]));
    await call("/api/plugin/presentMulmoScript", jsonPost({ kind: "updateScript", filePath: "stories/deck.json", script: {} }));
    await vi.waitFor(() => expect(documents.noteUserSave).toHaveBeenLastCalledWith([{ name: "stories/deck.json", deck: true }]));
  });

  it("names no file for a deck saved in a root of its own", async () => {
    const { call, documents } = serve();
    await call("/api/plugin/presentMulmoScript", jsonPost({ kind: "updateScript", filePath: "stories/deck.json", root: "workspace", script: {} }));
    await vi.waitFor(() => expect(documents.noteUserSave).toHaveBeenCalledWith([]));
  });

  it("does not take an agent's tool call, or a view's read, for a save", async () => {
    const { call, documents } = serve();
    const byAgent = { ...jsonPost({ kind: "saveDoc" }), headers: { "content-type": "application/json", "x-mulmoterminal-session": SESSION } };
    await call("/api/plugin/presentDocument", byAgent);
    await call("/api/plugin/presentDocument", jsonPost({ kind: "loadDoc", path: "a.md" }));
    await call("/api/plugin/presentDocument", jsonPost({ markdown: "# new" }));
    expect(documents.noteUserSave).not.toHaveBeenCalled();
  });
});

describe("the documents routes", () => {
  it("lists the documents", async () => {
    const row = { id: "d1", title: "Plan", kind: "document", updatedAt: 1, versions: 1, note: null, sessions: [] };
    const { call } = serve({ list: async () => [row as never] });
    expect((await call("/api/office/documents")).body).toEqual({ documents: [row] });
  });

  it("opens a document into a session and puts it in that session's pane", async () => {
    const { call, documents, stored, publish } = serve();
    expect((await call("/api/office/documents/d1/open", jsonPost({ sessionId: SESSION }))).status).toBe(200);
    expect(documents.open).toHaveBeenCalledWith("d1", SESSION);
    const result = { ...CARD, uuid: expect.any(String) };
    expect(stored).toHaveBeenCalledWith(SESSION, result);
    // Told apart from an agent's drawing, which enlarges its cell on the tiled grid.
    expect(publish).toHaveBeenCalledWith(`session:${SESSION}`, { ...stored.mock.calls[0]?.[1], ...OPENED_BY_USER });
  });

  it("says when each was shown, the one stored last being the later within one millisecond too", async () => {
    let store = (): void => undefined;
    const { call, stored } = serve();
    stored.mockImplementationOnce(() => new Promise((resolve) => (store = () => resolve(true))));
    const open = (id: string) => call(`/api/office/documents/${id}/open`, jsonPost({ sessionId: SESSION }));
    const now_ms = Date.now() + 1000;
    const clock = vi.spyOn(Date, "now").mockReturnValue(now_ms);
    const first = open("d1");
    await vi.waitFor(() => expect(stored).toHaveBeenCalledTimes(1));
    expect((await open("d2")).body).toEqual({ ok: true, shownAt: now_ms });
    store();
    expect((await first).body).toEqual({ ok: true, shownAt: now_ms + 1 });
    clock.mockRestore();
  });

  it("gives the time, and never the same or an earlier one", () => {
    const times = [100, 100, 100, 500, 400];
    const next = laterEachTime(() => times.shift() ?? 0);
    expect(Array.from({ length: 5 }, next)).toEqual([100, 101, 102, 500, 501]);
  });

  // A document an agent moved is shown again this way, and is the agent's doing.
  it("publishes a card as it was stored when the user did not open it", async () => {
    const storeToolResult = vi.fn<CardPresenterDeps["storeToolResult"]>(async () => true);
    const publish = vi.fn();
    await presentCard({ storeToolResult, publish, sessionChannel: (id) => `session:${id}` }, SESSION, CARD);
    expect(storeToolResult).toHaveBeenCalledWith(SESSION, { ...CARD, uuid: expect.any(String) });
    // The same uuid: a pane that gets the card both ways shows it once.
    expect(publish).toHaveBeenCalledWith(`session:${SESSION}`, storeToolResult.mock.calls[0]?.[1]);
  });

  it("refuses a session id that is not one, and a document that is not there", async () => {
    const { call, documents } = serve({ open: vi.fn(async () => null) });
    expect((await call("/api/office/documents/d1/open", jsonPost({ sessionId: "x" }))).status).toBe(400);
    expect(documents.open).not.toHaveBeenCalled();
    expect((await call("/api/office/documents/d1/open", jsonPost({ sessionId: SESSION }))).status).toBe(404);
  });

  it("refuses a write from a page that may not drive this server", async () => {
    const { call, documents } = serve({}, false);
    const open = { ...jsonPost({ sessionId: SESSION }), headers: { "content-type": "application/json", ...CROSS_SITE } };
    expect((await call("/api/office/documents/d1/open", open)).status).toBe(403);
    expect(documents.open).not.toHaveBeenCalled();
  });
});

describe("taking a document off the list", () => {
  it("removes it and answers ok", async () => {
    const { call, documents } = serve();
    const res = await call("/api/office/documents/d1", { method: "DELETE" });
    expect([res.status, res.body]).toEqual([200, { ok: true }]);
    expect(documents.remove).toHaveBeenCalledWith("d1");
  });

  it("answers 404 for a document that is not there", async () => {
    const { call } = serve({ remove: vi.fn(async () => false) });
    expect((await call("/api/office/documents/d1", { method: "DELETE" })).status).toBe(404);
  });

  it("refuses a page that may not drive this server", async () => {
    const { call, documents } = serve({}, false);
    expect((await call("/api/office/documents/d1", { method: "DELETE", headers: CROSS_SITE })).status).toBe(403);
    expect(documents.remove).not.toHaveBeenCalled();
  });
});

describe("a document's conversations", () => {
  it("answers which one opening it goes back to and which are closed", async () => {
    const { call, documents } = serve();
    const res = await call("/api/office/documents/d1/conversations");
    expect([res.status, res.body]).toEqual([200, { open: "s1", closed: ["s0"] }]);
    expect(documents.conversations).toHaveBeenCalledWith("d1");
  });

  it("answers 404 for a document it does not have", async () => {
    expect((await serve({ conversations: vi.fn(async () => null) }).call("/api/office/documents/d1/conversations")).status).toBe(404);
  });
});

describe("a document's versions", () => {
  it("lists them", async () => {
    const { call, documents } = serve();
    const res = await call("/api/office/documents/d1/versions");
    expect([res.status, res.body]).toEqual([200, { versions: [{ n: 2, at: 5, by: "user" }] }]);
    expect(documents.versions).toHaveBeenCalledWith("d1");
  });

  it("answers 404 for a document that is not there", async () => {
    const { call } = serve({ versions: vi.fn(async () => null) });
    expect((await call("/api/office/documents/d1/versions")).status).toBe(404);
  });

  it("restores one and answers the new version", async () => {
    const { call, documents } = serve();
    const res = await call("/api/office/documents/d1/versions/1/restore", { method: "POST" });
    expect([res.status, res.body]).toEqual([200, { ok: true, version: 3 }]);
    expect(documents.restore).toHaveBeenCalledWith("d1", 1);
  });

  it.each(["0", "-1", "1.5", "x", "99999999999999999999"])("refuses version %j without asking", async (n) => {
    const { call, documents } = serve();
    expect((await call(`/api/office/documents/d1/versions/${n}/restore`, { method: "POST" })).status).toBe(400);
    expect(documents.restore).not.toHaveBeenCalled();
  });

  it("answers 404 when there is no such version, and 500 when it could not be written", async () => {
    expect((await serve({ restore: vi.fn(async () => null) }).call("/api/office/documents/d1/versions/1/restore", { method: "POST" })).status).toBe(404);
    const failing = serve({ restore: vi.fn(async () => Promise.reject(new Error("EACCES"))) });
    expect((await failing.call("/api/office/documents/d1/versions/1/restore", { method: "POST" })).status).toBe(500);
  });

  it("refuses a restore from a page that may not drive this server", async () => {
    const { call, documents } = serve({}, false);
    expect((await call("/api/office/documents/d1/versions/1/restore", { method: "POST", headers: CROSS_SITE })).status).toBe(403);
    expect(documents.restore).not.toHaveBeenCalled();
  });
});

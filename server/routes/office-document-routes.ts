// MulmoOffice's documents over HTTP (server/office/documents.ts): the list the start screen shows,
// opening one into a conversation, and the two places the documents learn
// that something happened: a hook asking what to add to a message, and a save from a pane.
import { randomUUID } from "node:crypto";
import type { Express, Request } from "express";
import { SESSION_ID_RE } from "../config/env.js";
import { isRecord } from "../../common/isRecord.js";
import { OFFICE_DOCUMENTS_ROUTE, OFFICE_SESSIONS_ROUTE } from "../../common/officeDocuments.js";
import { SESSION_HEADER } from "../backends/files/presentPathRoot.js";
import type { OfficeDocuments } from "../office/documents.js";
import { noteOfficeSession, officeIntroFor } from "../office/officeSessions.js";
import type { ToolResult } from "../session/types.js";
import { requestOriginAllowed } from "./same-origin-guard.js";

export interface OfficeDocumentRouteDeps {
  documents: OfficeDocuments;
  isAllowedOrigin: (origin: string | undefined, remoteAddress: string | undefined) => boolean;
  storeToolResult: (sessionId: string, result: ToolResult) => Promise<unknown>;
  publish: (channel: string, data: unknown) => void;
  sessionChannel: (id: string) => string;
}

/** What a session's hook asks, to learn what to add to the message being sent. */
export const HOOK_CONTEXT_ROUTE = "/api/hook/context";
export const HOOK_SESSION_HEADER = "x-mt-session";

// What a plugin's view sends to save what the user changed in it. A tool call by an agent arrives
// at the same address, with the calling session in a header and none of these.
const SAVE_KINDS = new Set(["saveDoc", "saveSpreadsheet", "updateBeat", "updateScript"]);

const isUserSave = (req: Request): boolean => req.get(SESSION_HEADER) === undefined && isRecord(req.body) && SAVE_KINDS.has(String(req.body.kind));

const logFailure = (what: string) => (err: unknown) => console.warn(`[office] ${what} failed:`, err);

/** Before the plugin routes: it only watches a save go by, and acts once it has been answered. */
export function mountOfficeSaveWatch(app: Express, documents: OfficeDocuments): void {
  app.post("/api/plugin/:toolName", (req, res, next) => {
    if (isUserSave(req)) res.on("finish", () => void documents.noteUserSave().catch(logFailure("recording a save")));
    next();
  });
}

function mountHookContext(app: Express, documents: OfficeDocuments): void {
  // Answered as plain text: what a hook prints is what Claude Code adds to the message, and an
  // empty answer adds nothing. Never an error status, which the hook's caller would show.
  app.post(HOOK_CONTEXT_ROUTE, async (req, res) => {
    const sessionId = req.get(HOOK_SESSION_HEADER) ?? "";
    const event: unknown = isRecord(req.body) ? req.body.hook_event_name : null;
    const asked = event === "UserPromptSubmit" && SESSION_ID_RE.test(sessionId);
    if (!asked) return res.type("text/plain").send("");
    // How to work in MulmoOffice first, then what this conversation has not seen of its documents.
    const about = await documents.contextForPrompt(sessionId).catch(() => "");
    return res.type("text/plain").send([officeIntroFor(sessionId), about].filter(Boolean).join("\n\n"));
  });
}

export function mountOfficeDocumentRoutes(app: Express, deps: OfficeDocumentRouteDeps): void {
  const { documents } = deps;
  mountHookContext(app, documents);

  // The browser saying which sessions it shows in office mode (office/officeSessions.ts).
  app.post(OFFICE_SESSIONS_ROUTE, (req, res) => {
    if (!requestOriginAllowed(req, deps.isAllowedOrigin)) return res.status(403).json({ error: "forbidden origin" });
    const sessionId: unknown = isRecord(req.body) ? req.body.sessionId : null;
    if (typeof sessionId !== "string" || !SESSION_ID_RE.test(sessionId)) return res.status(400).json({ error: "invalid sessionId" });
    noteOfficeSession(sessionId);
    return res.json({ ok: true });
  });

  app.get(OFFICE_DOCUMENTS_ROUTE, async (req, res) => {
    if (!requestOriginAllowed(req, deps.isAllowedOrigin)) return res.status(403).json({ error: "forbidden origin" });
    return res.json({ documents: await documents.list() });
  });

  app.post(`${OFFICE_DOCUMENTS_ROUTE}/:id/open`, async (req, res) => {
    if (!requestOriginAllowed(req, deps.isAllowedOrigin)) return res.status(403).json({ error: "forbidden origin" });
    const sessionId: unknown = isRecord(req.body) ? req.body.sessionId : null;
    if (typeof sessionId !== "string" || !SESSION_ID_RE.test(sessionId)) return res.status(400).json({ error: "invalid sessionId" });
    const card = await documents.open(req.params.id, sessionId);
    if (!card) return res.status(404).json({ error: "no such document" });
    // The same way a tool's own result reaches the pane, so the document is on screen beside the chat.
    const result: ToolResult = { ...card, uuid: randomUUID() };
    if (await deps.storeToolResult(sessionId, result)) deps.publish(deps.sessionChannel(sessionId), result);
    return res.json({ ok: true });
  });
}

// MulmoOffice's documents over HTTP (server/office/documents.ts): the list the start screen shows,
// opening one into a conversation, and the two places the documents learn
// that something happened: a hook asking what to add to a message, and a save from a pane.
import { randomUUID } from "node:crypto";
import type { Express, Request } from "express";
import { SESSION_ID_RE } from "../config/env.js";
import { isRecord } from "../../common/isRecord.js";
import { OFFICE_DOCUMENTS_ROUTE, OFFICE_SESSIONS_ROUTE, OPENED_BY_USER, type OfficeOpenAnswer } from "../../common/officeDocuments.js";
import { SESSION_HEADER } from "../backends/files/presentPathRoot.js";
import type { OfficeDocuments, SavedName } from "../office/documents.js";
import type { DocCard } from "../office/documentRecord.js";
import { noteOfficeSession, officeIntroFor } from "../office/officeSessions.js";
import type { ToolResult } from "../session/types.js";
import { requestOriginAllowed } from "./same-origin-guard.js";

export interface CardPresenterDeps {
  storeToolResult: (sessionId: string, result: ToolResult) => Promise<unknown>;
  publish: (channel: string, data: unknown) => void;
  sessionChannel: (id: string) => string;
}

export interface OfficeDocumentRouteDeps extends CardPresenterDeps {
  documents: OfficeDocuments;
  isAllowedOrigin: (origin: string | undefined, remoteAddress: string | undefined) => boolean;
}

/** The time, later than any it gave before: cards shown within one millisecond keep their order. */
export function laterEachTime(now: () => number): () => number {
  let last = 0;
  return () => (last = Math.max(now(), last + 1));
}
const nextShownAt = laterEachTime(() => Date.now());

/** Put a document's card in a session's pane, the way a tool's own result reaches it: stored, so a
 *  reload shows it again, and published, so an open pane shows it now. `mark` is only published: it says how the card came. */
export async function presentCard(deps: CardPresenterDeps, sessionId: string, card: DocCard, mark: Partial<typeof OPENED_BY_USER> = {}): Promise<void> {
  const result: ToolResult = { ...card, uuid: randomUUID() };
  if (await deps.storeToolResult(sessionId, result)) deps.publish(deps.sessionChannel(sessionId), { ...result, ...mark });
}

/** What a session's hook asks, to learn what to add to the message being sent. */
export const HOOK_CONTEXT_ROUTE = "/api/hook/context";
export const HOOK_SESSION_HEADER = "x-mt-session";

// What a plugin's view sends to save what the user changed in it. A tool call by an agent arrives
// at the same address, with the calling session in a header and none of these.
const SAVE_KINDS = new Set(["saveDoc", "saveSpreadsheet", "updateBeat", "updateScript"]);

const isUserSave = (req: Request): boolean => req.get(SESSION_HEADER) === undefined && isRecord(req.body) && SAVE_KINDS.has(String(req.body.kind));

/** The file a save names: `path` for a document or a spreadsheet, `filePath` for a deck. */
function savedPaths(body: unknown): SavedName[] {
  // A deck saved in a named root is not a document here (office/documents.ts `presentedFile`).
  if (!isRecord(body) || (typeof body.root === "string" && body.root)) return [];
  const named = [
    { name: body.path, deck: false },
    { name: body.filePath, deck: true },
  ];
  return named.flatMap(({ name, deck }) => (typeof name === "string" && name ? [{ name, deck }] : []));
}

const logFailure = (what: string) => (err: unknown) => console.warn(`[office] ${what} failed:`, err);

/** Before the plugin routes: it only watches a save go by, and acts once it has been answered. */
export function mountOfficeSaveWatch(app: Express, documents: OfficeDocuments): void {
  app.post("/api/plugin/:toolName", (req, res, next) => {
    if (isUserSave(req)) {
      const stated = savedPaths(req.body);
      res.on("finish", () => void documents.noteUserSave(stated).catch(logFailure("recording a save")));
    }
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
    const intro = officeIntroFor(sessionId);
    const about = await documents.contextForPrompt(sessionId).catch(() => null);
    // Told only once the answer has gone out. The hook stops waiting after a few seconds, and what
    // it did not print the conversation did not get: that is told again with the next message.
    res.on("finish", () => {
      intro.delivered();
      about?.delivered().catch(logFailure("recording what a conversation was told"));
    });
    return res.type("text/plain").send([intro.text, about?.text ?? ""].filter(Boolean).join("\n\n"));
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

  app.delete(`${OFFICE_DOCUMENTS_ROUTE}/:id`, async (req, res) => {
    if (!requestOriginAllowed(req, deps.isAllowedOrigin)) return res.status(403).json({ error: "forbidden origin" });
    if (!(await documents.remove(req.params.id))) return res.status(404).json({ error: "no such document" });
    return res.json({ ok: true });
  });

  app.get(`${OFFICE_DOCUMENTS_ROUTE}/:id/conversations`, async (req, res) => {
    if (!requestOriginAllowed(req, deps.isAllowedOrigin)) return res.status(403).json({ error: "forbidden origin" });
    const conversations = await documents.conversations(req.params.id);
    if (!conversations) return res.status(404).json({ error: "no such document" });
    return res.json(conversations);
  });

  app.get(`${OFFICE_DOCUMENTS_ROUTE}/:id/versions`, async (req, res) => {
    if (!requestOriginAllowed(req, deps.isAllowedOrigin)) return res.status(403).json({ error: "forbidden origin" });
    const versions = await documents.versions(req.params.id);
    if (!versions) return res.status(404).json({ error: "no such document" });
    return res.json({ versions });
  });

  app.post(`${OFFICE_DOCUMENTS_ROUTE}/:id/versions/:n/restore`, async (req, res) => {
    if (!requestOriginAllowed(req, deps.isAllowedOrigin)) return res.status(403).json({ error: "forbidden origin" });
    const n = Number(req.params.n);
    if (!Number.isSafeInteger(n) || n < 1) return res.status(400).json({ error: "invalid version" });
    const version = await documents.restore(req.params.id, n).catch((err: unknown) => {
      console.warn("[office] restoring a version failed:", err);
      return undefined;
    });
    if (version === undefined) return res.status(500).json({ error: "the version could not be written back" });
    if (version === null) return res.status(404).json({ error: "no such document or version" });
    return res.json({ ok: true, version });
  });

  app.post(`${OFFICE_DOCUMENTS_ROUTE}/:id/open`, async (req, res) => {
    if (!requestOriginAllowed(req, deps.isAllowedOrigin)) return res.status(403).json({ error: "forbidden origin" });
    const sessionId: unknown = isRecord(req.body) ? req.body.sessionId : null;
    if (typeof sessionId !== "string" || !SESSION_ID_RE.test(sessionId)) return res.status(400).json({ error: "invalid sessionId" });
    const card = await documents.open(req.params.id, sessionId);
    if (!card) return res.status(404).json({ error: "no such document" });
    await presentCard(deps, sessionId, card, OPENED_BY_USER);
    // Taken once the card is out: two opened close together can be shown, and answered, in another order than asked for.
    const answer: OfficeOpenAnswer = { ok: true, shownAt: nextShownAt() };
    return res.json(answer);
  });
}

// MulmoOffice's documents: what the user comes back to, rather than the conversation that made it.
//
// A document is entered here when a tool presents one (a Markdown document, a spreadsheet, a slide
// deck) from a file in the workspace. From then on:
//
//   - a copy is kept as a version each time it changes: at the end of an agent's turn, and when
//     the user saves it in the pane;
//   - a note is kept about each recent conversation, taken from the reply that ended its turn;
//   - a conversation about it is told, with the user's next message, what it has not seen: the
//     document and the notes when it is new to it, or what the user changed by hand since.
//
// Every change to a record goes through one queue, so two hooks arriving together cannot each
// write over the other's.
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { OfficeDocumentKind, OfficeDocumentRow } from "../../common/officeDocuments.js";
import { isRecord } from "../../common/isRecord.js";
import {
  bindSession,
  changedSinceTurn,
  markTold,
  markTurnEnded,
  noteFromReply,
  recordContent,
  revisedBy,
  rowOfRecord,
  sessionOf,
  tellingFor,
  withNote,
  type DocCard,
  type DocRecord,
  type VersionAuthor,
} from "./documentRecord.js";
import { changeSummary, introduceOpened, tellChangedElsewhere, tellUserChanged, type TellingInput } from "./documentTelling.js";
import { readBody, type Body, type DocumentStore } from "./documentStore.js";

export interface PresentedResult {
  toolName: string;
  title?: unknown;
  data?: unknown;
}

interface Presented {
  kind: OfficeDocumentKind;
  file: string;
}

const KIND_OF_TOOL: Record<string, { kind: OfficeDocumentKind; field: string }> = {
  presentDocument: { kind: "document", field: "docPath" },
  presentSpreadsheet: { kind: "spreadsheet", field: "sheets" },
  presentMulmoScript: { kind: "slides", field: "filePath" },
};

const ARTIFACTS = "artifacts";

/** The file a tool result shows, when it is kept in the workspace: under its artifacts, or in a
 *  folder of the user's own there (an agent asked for an article often writes it beside the notes
 *  it was written from). A file anywhere else (a README in a repository) is not a document made
 *  here, and neither is one inside a hidden folder, which holds settings rather than work. */
export function presentedFile(result: PresentedResult, workspace: string): Presented | null {
  const known = KIND_OF_TOOL[result.toolName];
  const stated = known && isRecord(result.data) ? result.data[known.field] : null;
  if (!known || typeof stated !== "string" || !stated) return null;
  // A deck names its file from the artifacts directory (`stories/x.json`); the others from the workspace.
  const base = known.kind === "slides" && !stated.startsWith(`${ARTIFACTS}/`) ? path.join(workspace, ARTIFACTS) : workspace;
  const file = path.resolve(base, stated);
  const inside = path.relative(workspace, file);
  if (!inside || inside.startsWith("..") || path.isAbsolute(inside)) return null;
  return inside.split(path.sep).some((part) => part.startsWith(".")) ? null : { kind: known.kind, file };
}

/** The text of a Markdown document's first top-level heading. */
function firstHeading(text: string): string | null {
  const line = text.split("\n").find((candidate) => candidate.startsWith("# "));
  return line?.slice(2).trim() || null;
}

function titleInBody(kind: OfficeDocumentKind, text: string): string | null {
  if (kind === "document") return firstHeading(text);
  try {
    const parsed: unknown = JSON.parse(text);
    if (isRecord(parsed) && typeof parsed.title === "string" && parsed.title.trim()) return parsed.title.trim();
    const first: unknown = Array.isArray(parsed) ? parsed[0] : null;
    return isRecord(first) && typeof first.name === "string" && first.name.trim() ? first.name.trim() : null;
  } catch {
    return null;
  }
}

/** What to call the document: what the tool called it, else what it calls itself, else its file. */
export function titleOf(result: PresentedResult, presented: Presented, text: string): string {
  if (typeof result.title === "string" && result.title.trim()) return result.title.trim();
  return titleInBody(presented.kind, text) ?? path.basename(presented.file, path.extname(presented.file));
}

export interface OfficeDocumentsDeps {
  store: DocumentStore;
  workspace: string;
  /** The reply that ended the session's turn, read back when the event that reported the end did
   *  not carry it. Null when there is none to read. */
  replyOf: (sessionId: string) => Promise<string | null>;
  now?: () => number;
}

export interface OfficeDocuments {
  list: () => Promise<OfficeDocumentRow[]>;
  /** A tool showed something in `sessionId`'s pane. `byAgent` is false when the user put it there. */
  noteToolResult: (sessionId: string, result: PresentedResult, byAgent: boolean) => Promise<void>;
  /** What to add to the message the user is sending in `sessionId`. Empty: nothing. */
  contextForPrompt: (sessionId: string) => Promise<string>;
  /** `reply` is what the turn ended with, when the event reporting it said. */
  noteTurnEnded: (sessionId: string, reply?: string) => Promise<void>;
  /** The user saved something in a pane: any document may have changed. */
  noteUserSave: () => Promise<void>;
  /** `sessionId` is a conversation the user started from the document. Answers what its pane
   *  should show, or null when there is no such document. */
  open: (id: string, sessionId: string) => Promise<DocCard | null>;
}

interface Ctx {
  store: DocumentStore;
  workspace: string;
  replyOf: OfficeDocumentsDeps["replyOf"];
  now: () => number;
}

const isInside = (dir: string, file: string): boolean => {
  const inside = path.relative(dir, file);
  return inside !== "" && !inside.startsWith("..") && !path.isAbsolute(inside);
};

/** This workspace's documents. The store is the host's, and the host can be started on another
 *  workspace: a document of that one has a file here that is not there, and a card whose path
 *  would be read against the wrong workspace. */
const docsOf = async (ctx: Ctx): Promise<DocRecord[]> => (await ctx.store.all()).filter((doc) => isInside(ctx.workspace, doc.file));

async function docOf(ctx: Ctx, id: string): Promise<DocRecord | null> {
  const doc = await ctx.store.get(id);
  return doc && isInside(ctx.workspace, doc.file) ? doc : null;
}

const boundTo = async (ctx: Ctx, sessionId: string): Promise<DocRecord[]> => (await docsOf(ctx)).filter((doc) => sessionOf(doc, sessionId) !== null);

/** Bring the record up to the file: a new version when it has changed. */
async function sync(ctx: Ctx, doc: DocRecord, by: VersionAuthor, body?: Body | null): Promise<DocRecord> {
  const current = body ?? (await readBody(doc.file));
  if (!current) return doc;
  const next = recordContent(doc, current.digest, by, ctx.now());
  if (next !== doc) await ctx.store.save(next, current);
  return next;
}

interface Shown {
  sessionId: string;
  result: PresentedResult;
  presented: Presented;
  body: Body;
}

async function create(ctx: Ctx, { sessionId, result, presented, body }: Shown): Promise<void> {
  const title = titleOf(result, presented, body.text);
  const card: DocCard = { toolName: result.toolName, data: result.data, ...(typeof result.title === "string" ? { title: result.title } : {}) };
  const revised = revisedBy(await docsOf(ctx), sessionId, presented.kind, title);
  // A revision written as a new file: the document moves to it, and keeps its history.
  const base: DocRecord = revised
    ? { ...revised, file: presented.file, card }
    : { id: randomUUID(), title, kind: presented.kind, file: presented.file, card, createdAt: ctx.now(), versions: [], notes: [], sessions: [] };
  // Joined before the version is recorded, so the turn that made it is the one that changed it.
  await ctx.store.save(recordContent(bindSession(base, sessionId, true), body.digest, "agent", ctx.now()), body);
}

async function noteToolResult(ctx: Ctx, sessionId: string, result: PresentedResult, byAgent: boolean): Promise<void> {
  const presented = presentedFile(result, ctx.workspace);
  const body = presented ? await readBody(presented.file) : null;
  if (!presented || !body) return;
  const existing = (await docsOf(ctx)).find((doc) => doc.file === presented.file);
  if (!existing) {
    // Only an agent's own result starts a document: a file the user opened is not one yet.
    if (byAgent) await create(ctx, { sessionId, result, presented, body });
    return;
  }
  const bound = bindSession(existing, sessionId, byAgent);
  const synced = await sync(ctx, bound, byAgent ? "agent" : "user", body);
  if (synced === bound && bound !== existing) await ctx.store.save(bound);
}

async function tellingInput(ctx: Ctx, doc: DocRecord, sessionId: string, since: number | null): Promise<TellingInput> {
  const previous = since ?? doc.versions.at(-2)?.n ?? null;
  const before = previous === null ? null : await ctx.store.readVersion(doc, previous);
  const after = since === null ? null : ((await readBody(doc.file))?.text ?? null);
  return {
    doc,
    sessionId,
    previousFile: before === null || previous === null ? null : ctx.store.versionFile(doc, previous),
    change: changeSummary(before, after, doc.file),
  };
}

async function tell(ctx: Ctx, doc: DocRecord, sessionId: string): Promise<string | null> {
  const telling = tellingFor(doc, sessionId);
  if (telling.kind === "nothing") return null;
  if (telling.kind === "introduce") return introduceOpened(await tellingInput(ctx, doc, sessionId, null));
  const input = await tellingInput(ctx, doc, sessionId, telling.since);
  return telling.kind === "userChanged" ? tellUserChanged(input) : tellChangedElsewhere(input);
}

async function contextForPrompt(ctx: Ctx, sessionId: string): Promise<string> {
  const parts: string[] = [];
  for (const bound of await boundTo(ctx, sessionId)) {
    // Whatever changed the file since the last turn ended, it was not this conversation's agent.
    const doc = await sync(ctx, bound, "user");
    const text = await tell(ctx, doc, sessionId);
    if (text === null) continue;
    parts.push(text);
    await ctx.store.save(markTold(doc, sessionId));
  }
  return parts.join("\n\n");
}

async function noteTurnEnded(ctx: Ctx, sessionId: string, said: string | undefined): Promise<void> {
  const bound = await boundTo(ctx, sessionId);
  if (bound.length === 0) return;
  // The event's own text first: the transcript may not hold the reply yet when the turn ends.
  const reply = said?.trim() || (await ctx.replyOf(sessionId).catch(() => null));
  const note = reply ? noteFromReply(reply) : null;
  for (const before of bound) {
    const synced = await sync(ctx, before, "agent");
    // A reply that sums up the whole conversation always replaces the note. One that is only
    // this turn's does when the turn changed the document: an answer to a question is not a note.
    const keep = note !== null && (note.wholeConversation || changedSinceTurn(synced, sessionId));
    const noted = keep ? withNote(synced, sessionId, note.text, ctx.now()) : synced;
    const ended = markTurnEnded(noted, sessionId);
    if (ended !== synced) await ctx.store.save(ended);
  }
}

async function noteUserSave(ctx: Ctx): Promise<void> {
  for (const doc of await docsOf(ctx)) if (doc.sessions.length > 0) await sync(ctx, doc, "user");
}

async function open(ctx: Ctx, id: string, sessionId: string): Promise<DocCard | null> {
  const doc = await docOf(ctx, id);
  if (!doc) return null;
  const bound = bindSession(await sync(ctx, doc, "user"), sessionId, false);
  await ctx.store.save(bound);
  return bound.card;
}

export function createOfficeDocuments(deps: OfficeDocumentsDeps): OfficeDocuments {
  const ctx: Ctx = { store: deps.store, workspace: deps.workspace, replyOf: deps.replyOf, now: deps.now ?? Date.now };
  let queue: Promise<unknown> = Promise.resolve();

  function queued<T>(work: () => Promise<T>): Promise<T> {
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
  }

  return {
    list: async () => (await docsOf(ctx)).map(rowOfRecord).sort((a, b) => b.updatedAt - a.updatedAt),
    noteToolResult: (sessionId, result, byAgent) => queued(() => noteToolResult(ctx, sessionId, result, byAgent)),
    contextForPrompt: (sessionId) => queued(() => contextForPrompt(ctx, sessionId)),
    noteTurnEnded: (sessionId, reply) => queued(() => noteTurnEnded(ctx, sessionId, reply)),
    noteUserSave: () => queued(() => noteUserSave(ctx)),
    open: (id, sessionId) => queued(() => open(ctx, id, sessionId)),
  };
}

// MulmoOffice's documents: what the user comes back to, rather than the conversation that made it.
//
// A document is entered here when a tool presents one (a Markdown document, a spreadsheet, a slide
// deck) from a file under the workspace's artifacts. From then on:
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
import { stat, writeFile } from "node:fs/promises";
import { officeConversations, type OfficeConversationFacts, type OfficeConversations } from "../../common/officeDocuments.js";
import type { OfficeDocumentKind, OfficeDocumentRow, OfficeVersionRow } from "../../common/officeDocuments.js";
import { isRecord } from "../../common/isRecord.js";
import {
  bindSession,
  changedSinceTurn,
  forgetTold,
  markToldAt,
  markTurnEnded,
  latestVersion,
  noteFromReply,
  recordContent,
  recordRestored,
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
import { digestOf, readBody, type Body, type DocumentStore } from "./documentStore.js";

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

const isInside = (dir: string, file: string): boolean => {
  const inside = path.relative(dir, file);
  return inside !== "" && !inside.startsWith("..") && !path.isAbsolute(inside);
};

/** The one file a tool or a view means by `stated`, which depends on what names it. A deck names
 *  its file from the artifacts directory (`stories/x.json`). A document or a spreadsheet names it
 *  from the workspace (`artifacts/documents/x.md`, and equally `docs/design.md`), or in full. */
function fileNamed(workspace: string, stated: string, deck: boolean): string {
  const fromArtifacts = deck && !stated.startsWith(`${ARTIFACTS}/`);
  return path.resolve(fromArtifacts ? path.join(workspace, ARTIFACTS) : workspace, stated);
}

/** The file a tool result shows, when it is one kept under the workspace's artifacts: where the
 *  tools that make documents save them. A file anywhere else (a README in a repository, a folder of
 *  the user's own) is the user's, not a document made here. */
export function presentedFile(result: PresentedResult, workspace: string): Presented | null {
  const known = KIND_OF_TOOL[result.toolName];
  const stated = known && isRecord(result.data) ? result.data[known.field] : null;
  if (!known || typeof stated !== "string" || !stated) return null;
  // A deck from a named root names its file from that root, not from here: resolved against the
  // artifacts it could land on another deck of the same name.
  if (isRecord(result.data) && typeof result.data.root === "string" && result.data.root) return null;
  const file = fileNamed(workspace, stated, known.kind === "slides");
  return isInside(path.join(workspace, ARTIFACTS), file) ? { kind: known.kind, file } : null;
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
  /** Put `card` in the session's pane. Asked when a document moved to another file, of every other
   *  conversation about it: their panes would go on showing, and saving, the file it left. */
  showCard?: (sessionId: string, card: DocCard) => void;
  /** Whether the session's agent is in the middle of a turn. Absent: none ever is. */
  working?: (sessionId: string) => boolean;
  /** Whether the session is only taken to be idle (presumed-idle.ts): not enough to close it, since closing one ends its agent. */
  presumedIdle?: (sessionId: string) => boolean;
  now?: () => number;
  /** When a conversation was last written and how much, or null for one nothing was written in.
   *  Absent: none is known to be written, so none is gone back to and none is closed. */
  written?: (sessionId: string) => Promise<OfficeConversationFacts | null>;
}

export interface PromptContext {
  /** Empty: nothing to add. */
  text: string;
  /** Call once the text has reached the conversation. Until then nothing counts as told, so a
   *  message whose carrier gave up is told again with the next one. */
  delivered: () => Promise<void>;
}

/** A file as a view's save names it, and whether a deck's view did: the two name files differently. */
export interface SavedName {
  name: string;
  deck: boolean;
}

export interface OfficeDocuments {
  list: () => Promise<OfficeDocumentRow[]>;
  /** A tool showed something in `sessionId`'s pane. `byAgent` is false when the user put it there. */
  noteToolResult: (sessionId: string, result: PresentedResult, byAgent: boolean) => Promise<void>;
  /** What to add to the message the user is sending in `sessionId`. */
  contextForPrompt: (sessionId: string) => Promise<PromptContext>;
  /** `reply` is what the turn ended with, when the event reporting it said. */
  noteTurnEnded: (sessionId: string, reply?: string) => Promise<void>;
  /** The user saved a file in a pane, named as the view named it. Only that document is brought
   *  up to date: another one may be half way through an agent's own change. */
  noteUserSave: (saved: readonly SavedName[]) => Promise<void>;
  /** The session moved to another conversation, which has been told nothing. */
  noteConversationChanged: (sessionId: string) => Promise<void>;
  /** `sessionId` is a conversation the user started from the document. Answers what its pane
   *  should show, or null when there is no such document. */
  open: (id: string, sessionId: string) => Promise<DocCard | null>;
  /** Which conversation opening the document goes back to, and which are closed
   *  (common/officeDocuments.ts). Null when there is no such document. */
  conversations: (id: string) => Promise<OfficeConversations | null>;
  /** Take the document off the list: its record and versions go, the file it is about stays. False
   *  when this workspace has no such document. */
  remove: (id: string) => Promise<boolean>;
  /** The versions kept, newest first, or null when there is no such document. */
  versions: (id: string) => Promise<OfficeVersionRow[] | null>;
  /** Write version `n` back to the file, as a new version of the user's. What the file held is
   *  recorded first, so it can be gone back to. The new version's number, or null when there is no
   *  such document or version. */
  restore: (id: string, n: number) => Promise<number | null>;
}

interface Ctx {
  store: DocumentStore;
  workspace: string;
  replyOf: OfficeDocumentsDeps["replyOf"];
  working: (sessionId: string) => boolean;
  showCard: (sessionId: string, card: DocCard) => void;
  now: () => number;
}

/** Who made a version: the user, or an agent, and then whose when that is known. */
interface Author {
  by: VersionAuthor;
  session?: string;
}

const USER: Author = { by: "user" };

/** Who made a change found in the file. Between turns that is the user. While a conversation about
 *  the document has a turn running, it is that agent, and the change is not told to anyone as the
 *  user's own. With two of them running it is one of the two, and which is not known.
 *
 *  `asking` is the conversation whose message is being sent, which is left out: its turn is
 *  counted as running from the moment the message is submitted, and what it finds was there before. */
function finder(ctx: Ctx, doc: DocRecord, asking: string | null): Author {
  const running = doc.sessions.filter((other) => other.id !== asking && ctx.working(other.id));
  const [only] = running;
  if (!only) return USER;
  return running.length === 1 ? { by: "agent", session: only.id } : { by: "agent" };
}

/** Who changed the file when `sessionId`'s turn ends: its own agent, unless another conversation
 *  about the document is still in a turn. Then the bytes may be that agent's work in progress, and
 *  crediting the one that stopped first would give it the other's change and its note. */
function turnEndAuthor(ctx: Ctx, doc: DocRecord, sessionId: string): Author {
  const elsewhere = finder(ctx, doc, sessionId);
  return elsewhere.by === "agent" ? elsewhere : { by: "agent", session: sessionId };
}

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
async function sync(ctx: Ctx, doc: DocRecord, author: Author, body?: Body | null): Promise<DocRecord> {
  const current = body ?? (await readBody(doc.file));
  if (!current) return doc;
  const next = recordContent(doc, current.digest, author.by, ctx.now(), author.session);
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
  const recorded = recordContent(bindSession(base, sessionId, true), body.digest, "agent", ctx.now(), sessionId);
  const others = revised && revised.file !== presented.file ? revised.sessions.filter((other) => other.id !== sessionId) : [];
  // The other conversations know the file the document left. Each is introduced to it again, where
  // it is now, whether or not its content changed with the move.
  await ctx.store.save(
    others.reduce((doc, other) => forgetTold(doc, other.id), recorded),
    body,
  );
  // The presenting conversation's pane already shows the new file; the others are shown it now.
  for (const other of others) ctx.showCard(other.id, card);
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
  const synced = await sync(ctx, bound, byAgent ? { by: "agent", session: sessionId } : USER, body);
  if (synced === bound && bound !== existing) await ctx.store.save(bound);
}

async function tellingInput(ctx: Ctx, doc: DocRecord, sessionId: string, since: number | null): Promise<TellingInput> {
  const previous = since ?? doc.versions.at(-2)?.n ?? null;
  const before = previous === null ? null : await ctx.store.readVersion(doc, previous);
  const after = since === null ? null : ((await readBody(doc.file))?.text ?? null);
  return {
    doc,
    sessionId,
    previousFile: before?.file ?? null,
    change: changeSummary(before?.text ?? null, after, doc.file),
  };
}

async function tell(ctx: Ctx, doc: DocRecord, sessionId: string): Promise<string | null> {
  const telling = tellingFor(doc, sessionId);
  if (telling.kind === "nothing") return null;
  if (telling.kind === "introduce") return introduceOpened(await tellingInput(ctx, doc, sessionId, null));
  const input = await tellingInput(ctx, doc, sessionId, telling.since);
  return telling.kind === "userChanged" ? tellUserChanged(input) : tellChangedElsewhere(input);
}

/** What a message carries, and the versions it speaks of, at the file it names: recorded as told once it is delivered. */
interface Prepared {
  parts: string[];
  told: { id: string; n: number; digest: string; file: string }[];
}

async function prepareContext(ctx: Ctx, sessionId: string): Promise<Prepared> {
  const prepared: Prepared = { parts: [], told: [] };
  for (const bound of await boundTo(ctx, sessionId)) {
    try {
      // Whatever changed the file since the last turn ended, it was not this conversation's agent.
      const doc = await sync(ctx, bound, finder(ctx, bound, sessionId));
      const text = await tell(ctx, doc, sessionId);
      const newest = doc.versions.at(-1);
      if (text === null || !newest) continue;
      prepared.parts.push(text);
      prepared.told.push({ id: doc.id, n: newest.n, digest: newest.digest, file: doc.file });
    } catch (err) {
      // One document that cannot be read does not cost the conversation what the others add.
      console.warn(`[office] could not prepare what to tell about ${bound.id}:`, err);
    }
  }
  return prepared;
}

async function markDelivered(ctx: Ctx, sessionId: string, told: Prepared["told"]): Promise<void> {
  for (const { id, n, digest, file } of told) {
    const doc = await docOf(ctx, id);
    // A document that moved since was told at its old file; the conversation is still to hear of the new one.
    if (doc?.file === file) await ctx.store.save(markToldAt(doc, sessionId, n, digest));
  }
}

async function noteTurnEnded(ctx: Ctx, sessionId: string, said: string | undefined): Promise<void> {
  const bound = await boundTo(ctx, sessionId);
  if (bound.length === 0) return;
  // The event's own text first: the transcript may not hold the reply yet when the turn ends.
  const reply = said?.trim() || (await ctx.replyOf(sessionId).catch(() => null));
  const note = reply ? noteFromReply(reply) : null;
  for (const before of bound) {
    const synced = await sync(ctx, before, turnEndAuthor(ctx, before, sessionId));
    // A reply that sums up the whole conversation always replaces the note. One that is only
    // this turn's does when the turn changed the document: an answer to a question is not a note.
    const keep = note !== null && (note.wholeConversation || changedSinceTurn(synced, sessionId));
    const noted = keep ? withNote(synced, sessionId, note.text, ctx.now()) : synced;
    const ended = markTurnEnded(noted, sessionId);
    if (ended !== synced) await ctx.store.save(ended);
  }
}

async function noteUserSave(ctx: Ctx, stated: readonly SavedName[]): Promise<void> {
  // Each name is one file, read the way a tool's own result of that kind is: never two candidates.
  const saved = new Set(stated.map(({ name, deck }) => fileNamed(ctx.workspace, name, deck)));
  for (const doc of await docsOf(ctx)) if (saved.has(doc.file)) await sync(ctx, doc, USER);
}

async function noteConversationChanged(ctx: Ctx, sessionId: string): Promise<void> {
  for (const doc of await boundTo(ctx, sessionId)) await ctx.store.save(forgetTold(doc, sessionId));
}

async function versionsOf(ctx: Ctx, id: string): Promise<OfficeVersionRow[] | null> {
  const doc = await docOf(ctx, id);
  return doc ? doc.versions.map(({ n, at, by }) => ({ n, at, by })).reverse() : null;
}

/** What the file holds now, to be kept as a version before it is written over: null when it is gone.
 *  A file there that cannot be read as a version (too large) is not to be written over at all. */
async function bodyToKeep(file: string): Promise<Body | null> {
  const current = await readBody(file);
  if (!current && (await stat(file).catch(() => null))) throw new Error(`[office] ${file} could not be kept as a version`);
  return current;
}

async function restore(ctx: Ctx, id: string, n: number): Promise<number | null> {
  const doc = await docOf(ctx, id);
  // Read before anything is recorded: recording the file as it is can push the oldest copy out.
  const copy = doc?.versions.some((version) => version.n === n) ? await ctx.store.readVersion(doc, n) : null;
  if (!doc || !copy) return null;
  const current = await bodyToKeep(doc.file);
  const synced = await sync(ctx, doc, finder(ctx, doc, null), current);
  // Written by an agent or an editor while that was recorded: it would be lost under the restore.
  if ((await readBody(synced.file))?.digest !== current?.digest) throw new Error(`[office] ${synced.file} changed while it was being restored`);
  await writeFile(synced.file, copy.text);
  const body: Body = { text: copy.text, digest: digestOf(copy.text) };
  const restored = recordRestored(synced, body.digest, ctx.now());
  if (restored !== synced) await ctx.store.save(restored, body);
  return latestVersion(restored)?.n ?? null;
}

async function remove(ctx: Ctx, id: string): Promise<boolean> {
  const doc = await docOf(ctx, id);
  return doc ? ctx.store.remove(doc.id) : false;
}

async function open(ctx: Ctx, id: string, sessionId: string): Promise<DocCard | null> {
  const doc = await docOf(ctx, id);
  if (!doc) return null;
  // Nobody is left out: opened in a conversation whose agent is writing it, the change is that agent's.
  const bound = bindSession(await sync(ctx, doc, finder(ctx, doc, null)), sessionId, false);
  await ctx.store.save(bound);
  return bound.card;
}

export function createOfficeDocuments(deps: OfficeDocumentsDeps): OfficeDocuments {
  const ctx: Ctx = {
    store: deps.store,
    workspace: deps.workspace,
    replyOf: deps.replyOf,
    working: deps.working ?? (() => false),
    showCard: deps.showCard ?? (() => undefined),
    now: deps.now ?? Date.now,
  };
  let queue: Promise<unknown> = Promise.resolve();
  // Which conversation of each session a prepared message was for: a move (`/clear`, `/resume`)
  // starts the next, and a delivery prepared before it says nothing about the new one.
  const conversations = new Map<string, number>();
  const conversationOf = (sessionId: string): number => conversations.get(sessionId) ?? 0;

  function queued<T>(work: () => Promise<T>): Promise<T> {
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
  }

  return {
    // After the writes already queued: a document shown during a turn is recorded by then, so a read
    // made when the turn ends (the office's document tabs) includes it.
    list: async () => {
      await queue;
      return (await docsOf(ctx)).map(rowOfRecord).sort((a, b) => b.updatedAt - a.updatedAt);
    },
    conversations: async (id) => {
      const doc = (await docsOf(ctx)).find((each) => each.id === id);
      if (!doc) return null;
      const sessions = doc.sessions.map((session) => session.id);
      const facts = new Map(await Promise.all(sessions.map(async (session) => [session, (await deps.written?.(session).catch(() => null)) ?? null] as const)));
      const mayBeWorking = (session: string): boolean => ctx.working(session) || deps.presumedIdle?.(session) === true;
      return officeConversations(sessions, (session) => facts.get(session) ?? null, mayBeWorking, ctx.now());
    },
    noteToolResult: (sessionId, result, byAgent) => queued(() => noteToolResult(ctx, sessionId, result, byAgent)),
    contextForPrompt: async (sessionId) => {
      const { prepared, conversation } = await queued(async () => ({
        prepared: await prepareContext(ctx, sessionId),
        conversation: conversationOf(sessionId),
      }));
      const delivered = async (): Promise<void> => {
        if (conversationOf(sessionId) === conversation) await markDelivered(ctx, sessionId, prepared.told);
      };
      return { text: prepared.parts.join("\n\n"), delivered: () => queued(delivered) };
    },
    noteTurnEnded: (sessionId, reply) => queued(() => noteTurnEnded(ctx, sessionId, reply)),
    noteUserSave: (stated) => queued(() => noteUserSave(ctx, stated)),
    noteConversationChanged: (sessionId) =>
      queued(() => {
        conversations.set(sessionId, conversationOf(sessionId) + 1);
        return noteConversationChanged(ctx, sessionId);
      }),
    open: (id, sessionId) => queued(() => open(ctx, id, sessionId)),
    // Queued like every change, so a save already on its way is written before, not after, and
    // cannot bring the record back.
    remove: (id) => queued(() => remove(ctx, id)),
    versions: (id) => queued(() => versionsOf(ctx, id)),
    restore: (id, n) => queued(() => restore(ctx, id, n)),
  };
}

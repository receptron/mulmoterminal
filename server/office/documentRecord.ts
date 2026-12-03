// One MulmoOffice document as it is kept: the file the user sees, the versions it has been through,
// a note about each recent conversation, and what each conversation has been told about it.
//
// Everything here is a pure change to a record. Reading the file and writing the record are
// documentStore.ts's; deciding when is documents.ts's.
import type { OfficeDocumentKind, OfficeDocumentRow } from "../../common/officeDocuments.js";

export type VersionAuthor = "agent" | "user";

export interface DocVersion {
  n: number;
  at: number;
  by: VersionAuthor;
  digest: string;
  /** The conversation whose agent made it, when that is known. */
  session?: string;
}

export interface DocNote {
  session: string;
  at: number;
  text: string;
}

/** A conversation about the document. */
export interface DocSession {
  id: string;
  /** The newest version this conversation knows of. Null: it has not been told about the document. */
  seen: number | null;
  /** The version before the first change by the user it has not been told of. Null: none pending. */
  base: number | null;
}

/** What the pane is given to show the document: a tool result without its id. */
export interface DocCard {
  toolName: string;
  title?: string;
  data: unknown;
}

export interface DocRecord {
  id: string;
  title: string;
  kind: OfficeDocumentKind;
  /** The file the user sees, absolute. */
  file: string;
  card: DocCard;
  createdAt: number;
  versions: DocVersion[];
  notes: DocNote[];
  sessions: DocSession[];
}

export const MAX_VERSIONS = 20;
const MAX_NOTES = 3;
const MAX_SESSIONS = 8;
export const NOTE_MAX_CHARS = 1500;

export const latestVersion = (doc: DocRecord): DocVersion | null => doc.versions.at(-1) ?? null;

export const sessionOf = (doc: DocRecord, sessionId: string): DocSession | null => doc.sessions.find((session) => session.id === sessionId) ?? null;

/** The record with `session` put first, replacing its earlier entry. */
function withSession(doc: DocRecord, session: DocSession): DocRecord {
  const others = doc.sessions.filter((existing) => existing.id !== session.id);
  return { ...doc, sessions: [session, ...others].slice(0, MAX_SESSIONS) };
}

/** A conversation joins the document. `knows` is whether it has seen the newest version: the one
 *  that made the document has, one opened from the list has not. A conversation that knows a
 *  document with no version yet has seen version 0, so the first one counts as its own change. */
export function bindSession(doc: DocRecord, sessionId: string, knows: boolean): DocRecord {
  const existing = sessionOf(doc, sessionId);
  if (existing) return withSession(doc, existing);
  return withSession(doc, { id: sessionId, seen: knows ? (latestVersion(doc)?.n ?? 0) : null, base: null });
}

/** The document has a version newer than the last this conversation's turn ended on: its turn
 *  changed it, whether the copy was taken at the turn's end or when a tool presented it. */
export function changedSinceTurn(doc: DocRecord, sessionId: string): boolean {
  const seen = sessionOf(doc, sessionId)?.seen;
  if (seen === null || seen === undefined) return false;
  return doc.versions.some((version) => version.n > seen && version.session === sessionId);
}

/** The newest version the conversation knows of once its turn has ended: the one it had seen, and
 *  past it only the versions its own agent made one after another. A version another conversation
 *  made while this one's turn ran is not one it has read. */
function seenAfterTurn(doc: DocRecord, sessionId: string, seen: number): number {
  let known = seen;
  for (const version of doc.versions) {
    if (version.n <= known) continue;
    if (version.session !== sessionId) break;
    known = version.n;
  }
  return known;
}

/** Whether some conversation has already been told of the newest version, so a further change must
 *  be a version of its own: folded into the one it knows, it would never hear of the change. */
function newestIsKnown(doc: DocRecord, newest: number): boolean {
  return doc.sessions.some((session) => session.base === null && session.seen !== null && session.seen >= newest);
}

/**
 * The file now reads as `digest`. Nothing changes when the newest version already does.
 *
 * Changes by the user that follow one another are one version, while no conversation has been told
 * of it: an editor that saves as the user types would otherwise push out every version worth
 * keeping. Only the newest `MAX_VERSIONS` are kept.
 */
export function recordContent(doc: DocRecord, digest: string, by: VersionAuthor, now: number, session?: string): DocRecord {
  const latest = latestVersion(doc);
  if (latest?.digest === digest) return doc;
  const before = doc.versions.at(-2);
  if (latest && latest.by === "user" && by === "user" && before && !newestIsKnown(doc, latest.n)) {
    // Typed back to what it was: the change is gone, and nobody needs telling.
    if (before.digest === digest) return undoUserVersion(doc, latest.n, before.n);
    return { ...doc, versions: [...doc.versions.slice(0, -1), { ...latest, at: now, digest }] };
  }
  return appendVersion(doc, digest, by, now, session);
}

function appendVersion(doc: DocRecord, digest: string, by: VersionAuthor, now: number, session?: string): DocRecord {
  const latest = latestVersion(doc);
  const added: DocVersion = { n: (latest?.n ?? 0) + 1, at: now, by, digest, ...(by === "agent" && session ? { session } : {}) };
  const versions = [...doc.versions, added].slice(-MAX_VERSIONS);
  if (by !== "user" || !latest) return { ...doc, versions };
  // Every conversation not already waiting to hear of a change now is, from the version before it.
  return { ...doc, versions, sessions: doc.sessions.map((session) => (session.base === null ? { ...session, base: latest.n } : session)) };
}

/** The user put an earlier version back: always a version of its own, never folded into the user's
 *  change before it, so the version it replaced can be gone back to as well. */
export function recordRestored(doc: DocRecord, digest: string, now: number): DocRecord {
  return latestVersion(doc)?.digest === digest ? doc : appendVersion(doc, digest, "user", now);
}

function undoUserVersion(doc: DocRecord, undone: number, back: number): DocRecord {
  const sessions = doc.sessions.map((session) => ({
    ...session,
    base: session.base === back ? null : session.base,
    seen: session.seen === undone ? back : session.seen,
  }));
  return { ...doc, versions: doc.versions.slice(0, -1), sessions };
}

/** What a conversation is to be told with the user's next message. */
export type Telling = { kind: "introduce" } | { kind: "userChanged"; since: number } | { kind: "changedElsewhere"; since: number } | { kind: "nothing" };

export function tellingFor(doc: DocRecord, sessionId: string): Telling {
  const session = sessionOf(doc, sessionId);
  const latest = latestVersion(doc);
  if (!session || !latest) return { kind: "nothing" };
  if (session.seen === null) return { kind: "introduce" };
  if (session.base !== null) return { kind: "userChanged", since: session.base };
  if (latest.n > session.seen) return { kind: "changedElsewhere", since: session.seen };
  return { kind: "nothing" };
}

/** The conversation has been told everything up to version `n`, as it read then (`digest`). An
 *  edit by the user after that version is still to be told, from `n`. When version `n` no longer
 *  reads that way, the user's later saves were folded into it: nothing is marked, and the
 *  conversation is told again from where it was. */
export function markToldAt(doc: DocRecord, sessionId: string, n: number, digest: string): DocRecord {
  if (!sessionOf(doc, sessionId) || doc.versions.find((version) => version.n === n)?.digest !== digest) return doc;
  const editedSince = doc.versions.some((version) => version.n > n && version.by === "user");
  const told = { seen: n, base: editedSince ? n : null };
  return { ...doc, sessions: doc.sessions.map((existing) => (existing.id === sessionId ? { ...existing, ...told } : existing)) };
}

/** The conversation has been told everything up to the newest version. */
export function markTold(doc: DocRecord, sessionId: string): DocRecord {
  const latest = latestVersion(doc);
  return latest ? markToldAt(doc, sessionId, latest.n, latest.digest) : doc;
}

/** The session moved to another conversation (a `/clear`, a `/resume`): the new one has been told
 *  nothing, so the document is introduced to it again. */
export function forgetTold(doc: DocRecord, sessionId: string): DocRecord {
  if (!sessionOf(doc, sessionId)) return doc;
  return { ...doc, sessions: doc.sessions.map((existing) => (existing.id === sessionId ? { ...existing, seen: null, base: null } : existing)) };
}

/** The conversation's own turn ended: it knows the versions its agent made. A change by the user
 *  it has not been told of stays pending, since it may have been made while the turn ran, and so
 *  does one another conversation made. */
export function markTurnEnded(doc: DocRecord, sessionId: string): DocRecord {
  const session = sessionOf(doc, sessionId);
  if (!session || session.seen === null) return doc;
  const seen = seenAfterTurn(doc, sessionId, session.seen);
  if (seen === session.seen) return doc;
  return { ...doc, sessions: doc.sessions.map((existing) => (existing.id === sessionId ? { ...existing, seen } : existing)) };
}

/** Keep `text` as the note about `sessionId`'s conversation, newest first, one per conversation. */
export function withNote(doc: DocRecord, sessionId: string, text: string, now: number): DocRecord {
  const clipped = text.trim().slice(0, NOTE_MAX_CHARS);
  if (!clipped) return doc;
  const others = doc.notes.filter((note) => note.session !== sessionId);
  return { ...doc, notes: [{ session: sessionId, at: now, text: clipped }, ...others].slice(0, MAX_NOTES) };
}

// The closing summary a session ends its reply with follows a rule on a line of its own.
const SUMMARY_RULE = /\n-{3,}[ \t]*\n/g;

/** The part of a reply worth keeping as the note, and whether it is a summary of the whole
 *  conversation (the part after the last rule) or only this turn's reply. */
export function noteFromReply(reply: string): { text: string; wholeConversation: boolean } {
  const rules = [...reply.matchAll(SUMMARY_RULE)];
  const last = rules.at(-1);
  if (!last) return { text: reply.trim(), wholeConversation: false };
  const tail = reply.slice(last.index + last[0].length).trim();
  return tail ? { text: tail, wholeConversation: true } : { text: reply.trim(), wholeConversation: false };
}

export function rowOfRecord(doc: DocRecord): OfficeDocumentRow {
  return {
    id: doc.id,
    title: doc.title,
    kind: doc.kind,
    updatedAt: latestVersion(doc)?.at ?? doc.createdAt,
    versions: doc.versions.length,
    note: doc.notes[0]?.text ?? null,
    notes: doc.notes.map(({ session, at, text }) => ({ session, at, text })),
    sessions: doc.sessions.map((session) => session.id),
  };
}

const sameTitle = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The document a conversation is revising when it presents a NEW file: one it already belongs to,
 *  of the same kind and title. An agent often writes a revision as a fresh file. */
export function revisedBy(docs: readonly DocRecord[], sessionId: string, kind: OfficeDocumentKind, title: string): DocRecord | null {
  return docs.find((doc) => doc.kind === kind && sameTitle(doc.title, title) && sessionOf(doc, sessionId) !== null) ?? null;
}

// A document as MulmoOffice's list shows it (server/office/). One row per document, whatever
// files it is kept in underneath.

import { isRecord } from "./isRecord.js";

export const OFFICE_DOCUMENT_KINDS = ["document", "spreadsheet", "slides"] as const;
export type OfficeDocumentKind = (typeof OFFICE_DOCUMENT_KINDS)[number];

/** Added to a document's card as it is published because the user opened it (server/routes/office-document-routes.ts). An
 *  agent's drawing has none, and may enlarge its cell on the tiled grid. */
export const OPENED_BY_USER = { openedByUser: true } as const;
export const isOpenedByUser = (published: unknown): boolean => isRecord(published) && published.openedByUser === true;

/** What was kept of one conversation about a document: the end of the reply that closed its last
 *  turn (server/office/documentRecord.ts `noteFromReply`). */
export interface OfficeDocumentNote {
  /** The conversation it is about. */
  session: string;
  /** When that turn ended, ms since the epoch. */
  at: number;
  text: string;
}

export interface OfficeDocumentRow {
  id: string;
  title: string;
  kind: OfficeDocumentKind;
  /** When the document last changed, ms since the epoch. */
  updatedAt: number;
  /** How many versions are kept. */
  versions: number;
  /** The newest note about the last conversation, or null before any turn has ended. */
  note: string | null;
  /** The notes kept about its recent conversations, newest first. A new conversation about the
   *  document is handed them with its first message, and shows the newest where it begins. */
  notes: OfficeDocumentNote[];
  /** The conversations about it, newest first. */
  sessions: string[];
}

/** A version kept of a document, as its Versions list shows it. */
export interface OfficeVersionRow {
  n: number;
  /** When it was recorded, ms since the epoch. */
  at: number;
  by: "agent" | "user";
}

export const OFFICE_DOCUMENTS_ROUTE = "/api/office/documents";

/** The answer to opening a document in a conversation. */
export interface OfficeOpenAnswer {
  ok: true;
  /** When its card was put in the conversation's pane, ms since the epoch. No two answers have the same, so they tell which card was put there last. */
  shownAt: number;
}

/** When the card of an open was shown. A server from before it said so leaves it to `now_ms`, the time of its answer. */
export const shownAtOf = (answer: unknown, now_ms: number): number => (isRecord(answer) && typeof answer.shownAt === "number" ? answer.shownAt : now_ms);

/** Where the browser says which sessions it shows in office mode. */
export const OFFICE_SESSIONS_ROUTE = "/api/office/sessions";

const isKind = (value: unknown): value is OfficeDocumentKind => OFFICE_DOCUMENT_KINDS.some((kind) => kind === value);

function noteOf(value: unknown): OfficeDocumentNote | null {
  if (!isRecord(value)) return null;
  const { session, at, text } = value;
  return typeof session === "string" && typeof at === "number" && typeof text === "string" ? { session, at, text } : null;
}

function rowOf(value: unknown): OfficeDocumentRow | null {
  if (!isRecord(value)) return null;
  const { id, title, kind, updatedAt, versions, note, notes, sessions } = value;
  if (typeof id !== "string" || typeof title !== "string" || !isKind(kind)) return null;
  if (typeof updatedAt !== "number" || typeof versions !== "number") return null;
  return {
    id,
    title,
    kind,
    updatedAt,
    versions,
    note: typeof note === "string" ? note : null,
    notes: Array.isArray(notes) ? notes.flatMap((each) => noteOf(each) ?? []) : [],
    sessions: Array.isArray(sessions) ? sessions.filter((session): session is string => typeof session === "string") : [],
  };
}

/** The rows in a list answer, or null when the answer carries no list: not known to be empty. */
export function listedDocumentRows(answer: unknown): OfficeDocumentRow[] | null {
  return isRecord(answer) && Array.isArray(answer.documents) ? officeDocumentRows(answer) : null;
}

/** The rows in a list answer, dropping any that is not one. */
export function officeDocumentRows(answer: unknown): OfficeDocumentRow[] {
  const list = isRecord(answer) ? answer.documents : null;
  return Array.isArray(list) ? list.map(rowOf).filter((row): row is OfficeDocumentRow => row !== null) : [];
}

/** Where a conversation about a document picks up: the document, and the note kept about the
 *  conversation before it. */
export interface OfficeChatStart {
  id: string;
  title: string;
  kind: OfficeDocumentKind;
  note: OfficeDocumentNote;
}

/** What the conversation `sessionId` starts from, one entry per document it is about that has a
 *  note from ANOTHER conversation. `startedAt` is when its first turn began, or null when nothing
 *  has been said in it: a note written after that is about a later conversation, and does not
 *  belong at the start of this one. */
export function chatStartNotes(rows: readonly OfficeDocumentRow[], sessionId: string, startedAt: number | null): OfficeChatStart[] {
  return rows.flatMap((row) => {
    if (!row.sessions.includes(sessionId)) return [];
    const note = row.notes.find((each) => each.session !== sessionId && (startedAt === null || each.at < startedAt));
    return note ? [{ id: row.id, title: row.title, kind: row.kind, note }] : [];
  });
}

function versionOf(value: unknown): OfficeVersionRow | null {
  if (!isRecord(value)) return null;
  const { n, at, by } = value;
  if (typeof n !== "number" || typeof at !== "number" || (by !== "agent" && by !== "user")) return null;
  return { n, at, by };
}

/** The versions in a versions answer, newest first as sent, dropping any that is not one. */
export function officeVersionRows(answer: unknown): OfficeVersionRow[] {
  const list = isRecord(answer) ? answer.versions : null;
  return Array.isArray(list) ? list.map(versionOf).filter((row): row is OfficeVersionRow => row !== null) : [];
}

/** A conversation about a document is closed once nothing has been written in it for this long:
 *  the next day's work starts a new one from the note it left, not from yesterday's whole context. */
export const OFFICE_CONVERSATION_IDLE_MS = 12 * 60 * 60 * 1000;
/** ...or once what it has written is larger than this. The size of the transcript stands in for
 *  the size of the context: it is what there is to measure without asking the agent. */
export const OFFICE_CONVERSATION_MAX_BYTES = 2 * 1024 * 1024;

/** What is known of a conversation that has been written: when last, and how much. */
export interface OfficeConversationFacts {
  at: number;
  bytes: number;
}

/** Whether a conversation is closed: opening its document starts a new one from its note. Never
 *  one in the middle of a turn. */
export function officeConversationClosed(facts: OfficeConversationFacts, working: boolean, now: number): boolean {
  if (working) return false;
  return now - facts.at > OFFICE_CONVERSATION_IDLE_MS || facts.bytes > OFFICE_CONVERSATION_MAX_BYTES;
}

/** The conversations about one document, as opening it needs them. */
export interface OfficeConversations {
  /** The newest one that is written and not closed: the one opening the document goes back to. */
  open: string | null;
  /** The ones that are closed. One nothing has been said in is neither. */
  closed: string[];
}

/** `sessions` newest first; `factsOf` answers null for one nothing has been written in. */
export function officeConversations(
  sessions: readonly string[],
  factsOf: (session: string) => OfficeConversationFacts | null,
  working: (session: string) => boolean,
  now: number,
): OfficeConversations {
  const written = sessions.flatMap((session) => {
    const facts = factsOf(session);
    return facts ? [{ session, closed: officeConversationClosed(facts, working(session), now) }] : [];
  });
  return { open: written.find((each) => !each.closed)?.session ?? null, closed: written.filter((each) => each.closed).map((each) => each.session) };
}

/** A conversations answer off the wire, or null when it is not one. */
export function officeConversationsOf(answer: unknown): OfficeConversations | null {
  if (!isRecord(answer) || !Array.isArray(answer.closed)) return null;
  const { open, closed } = answer;
  if (open !== null && typeof open !== "string") return null;
  return { open, closed: closed.filter((each): each is string => typeof each === "string") };
}

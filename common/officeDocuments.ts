// A document as MulmoOffice's list shows it (server/office/). One row per document, whatever
// files it is kept in underneath.

import { isRecord } from "./isRecord.js";

export const OFFICE_DOCUMENT_KINDS = ["document", "spreadsheet", "slides"] as const;
export type OfficeDocumentKind = (typeof OFFICE_DOCUMENT_KINDS)[number];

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
/** Where the browser says which sessions it shows in office mode. */
export const OFFICE_SESSIONS_ROUTE = "/api/office/sessions";

const isKind = (value: unknown): value is OfficeDocumentKind => OFFICE_DOCUMENT_KINDS.some((kind) => kind === value);

function rowOf(value: unknown): OfficeDocumentRow | null {
  if (!isRecord(value)) return null;
  const { id, title, kind, updatedAt, versions, note, sessions } = value;
  if (typeof id !== "string" || typeof title !== "string" || !isKind(kind)) return null;
  if (typeof updatedAt !== "number" || typeof versions !== "number") return null;
  return {
    id,
    title,
    kind,
    updatedAt,
    versions,
    note: typeof note === "string" ? note : null,
    sessions: Array.isArray(sessions) ? sessions.filter((session): session is string => typeof session === "string") : [],
  };
}

/** The rows in a list answer, dropping any that is not one. */
export function officeDocumentRows(answer: unknown): OfficeDocumentRow[] {
  const list = isRecord(answer) ? answer.documents : null;
  return Array.isArray(list) ? list.map(rowOf).filter((row): row is OfficeDocumentRow => row !== null) : [];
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

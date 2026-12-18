// The office's document tabs: one per conversation on the grid that is about a document
// (plans/feat-office-document-tabs.md). A tab is a conversation already open, so nothing is kept
// for it: the grid's cells and the documents list decide the strip.
import type { OfficeDocumentKind, OfficeDocumentRow } from "../../common/officeDocuments";
import type { Cell } from "./gridTabs";
import { officeSessionIds } from "./officeCell";

export interface OfficeDocumentTab {
  uid: number;
  session: string;
  documentId: string;
  title: string;
  kind: OfficeDocumentKind;
}

/** When the user opened each document in each conversation on this page: session → document id → ms. */
export type OpenedIn = ReadonlyMap<string, ReadonlyMap<string, number>>;

/** The document a conversation's tab is named after: the one it last showed, as far as this page
 *  can tell. The user opening it here and it changing both put it on screen, so the later of the two
 *  wins; ties go to the newer document in the list. */
export function tabDocument(docs: readonly OfficeDocumentRow[], session: string, openedIn: OpenedIn): OfficeDocumentRow | null {
  const opened = openedIn.get(session);
  const shownAt = (doc: OfficeDocumentRow): number => Math.max(doc.updatedAt, opened?.get(doc.id) ?? 0);
  const about = docs.filter((doc) => doc.sessions.includes(session));
  return about.reduce<OfficeDocumentRow | null>((best, doc) => (best === null || shownAt(doc) > shownAt(best) ? doc : best), null);
}

/** The tabs, in grid order: the workspace's office conversations that are about a document. */
export function officeDocumentTabs(cells: readonly Cell[], workspace: string, docs: readonly OfficeDocumentRow[], openedIn: OpenedIn): OfficeDocumentTab[] {
  const office = new Set(officeSessionIds(cells, workspace));
  return cells.flatMap((cell) => {
    if (!cell.session || !office.has(cell.session)) return [];
    const doc = tabDocument(docs, cell.session, openedIn);
    return doc ? [{ uid: cell.uid, session: cell.session, documentId: doc.id, title: doc.title, kind: doc.kind }] : [];
  });
}

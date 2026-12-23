// What the user opened where on this page, for naming the office's document tabs
// (components/officeDocumentTabs.ts). Not saved: after a reload a tab is named after the document
// that changed last.
import { reactive, ref } from "vue";
import type { OpenedIn } from "../components/officeDocumentTabs";

const opened = reactive(new Map<string, Map<string, number>>());
const opens = ref(0);

export const officeOpenedIn = (): OpenedIn => opened;
/** Counted up on each open, for whoever reads the documents list again then. */
export const officeOpens = (): number => opens.value;

/** The user opened document `documentId` in conversation `session`, which showed it at `shownAt_ms`, null when that is not
 *  known. An answer to an earlier open that comes in late does not take the time back. */
export function noteOpenedIn(session: string, documentId: string, shownAt_ms: number | null): void {
  opens.value += 1;
  if (shownAt_ms === null) return;
  const forSession = opened.get(session) ?? new Map<string, number>();
  forSession.set(documentId, Math.max(shownAt_ms, forSession.get(documentId) ?? 0));
  opened.set(session, forSession);
}

/** Forget what was opened where, for the next test. */
export function forgetOpenedIn(): void {
  opened.clear();
}

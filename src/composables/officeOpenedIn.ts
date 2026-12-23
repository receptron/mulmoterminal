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

/** The user opened document `documentId` in conversation `session`, which showed it at `now_ms`. */
export function noteOpenedIn(session: string, documentId: string, now_ms: number = Date.now()): void {
  const forSession = opened.get(session) ?? new Map<string, number>();
  forSession.set(documentId, now_ms);
  opened.set(session, forSession);
  opens.value += 1;
}

/** Forget what was opened where, for the next test. */
export function forgetOpenedIn(): void {
  opened.clear();
}

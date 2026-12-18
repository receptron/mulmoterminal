// Where an office conversation about a document begins: the note kept about the conversation
// before it (common/officeDocuments.ts `chatStartNotes`).
//
// Opening a document whose conversation is no longer on screen starts a NEW conversation rather
// than resuming the old one, so its context does not grow without end. The agent is handed the
// notes with the user's first message (server/office/documentTelling.ts). This is the same note for
// the person: without it a document they worked on yesterday opens beside an empty chat.
import { computed, ref, watch } from "vue";
import { OFFICE_DOCUMENTS_ROUTE, chatStartNotes, officeDocumentRows, type OfficeChatStart, type OfficeDocumentRow } from "../../common/officeDocuments";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";

/** Counted up when a conversation has been made about a document, which is after its chat came up. */
const changes = ref(0);
export function officeDocumentsChanged(): void {
  changes.value += 1;
}
/** How many times a conversation has been made about a document, for whoever reads the list again then. */
export const officeDocumentsChanges = (): number => changes.value;

/** What the conversation `sessionId()` starts from, given when its first turn began (null when
 *  nothing has been said). Empty for a conversation about no document, and when the list cannot be
 *  read: this is an addition to the chat, and its absence is not worth an error in it. */
export function useOfficeChatStart(sessionId: () => string | null, startedAt: () => number | null) {
  const rows = ref<OfficeDocumentRow[]>([]);
  let asked = 0;
  async function load(): Promise<void> {
    const my = ++asked;
    if (!sessionId()) {
      rows.value = [];
      return;
    }
    try {
      const res = await fetchWithTimeout(OFFICE_DOCUMENTS_ROUTE);
      const answer: unknown = res.ok ? await res.json() : null;
      if (my === asked) rows.value = officeDocumentRows(answer);
    } catch {
      if (my === asked) rows.value = [];
    }
  }
  watch([sessionId, changes], () => void load(), { immediate: true });
  return computed((): OfficeChatStart[] => {
    const session = sessionId();
    return session ? chatStartNotes(rows.value, session, startedAt()) : [];
  });
}

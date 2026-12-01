// What the office's part of the toolbar has open. Kept for the life of the page rather than by the
// bar: the bar is drawn only while the office is on screen, and coming back from the grid must
// find the office as it was left (plans/feat-office-toolbar-switch.md).
import { ref } from "vue";

/** Whether the documents list is over the conversation. */
export const officeDocumentsOpen = ref(false);

let decided = false;

/** The user chose where to be, or the first look at the documents has been taken: from here the
 *  list read at the start no longer decides what is on screen. Answers whether it still could. */
export function officeStartDecided(): boolean {
  const was = decided;
  decided = true;
  return was;
}

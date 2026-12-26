// A dialog that shows a text in a read-only box and copies it: the keyboard goes into the box when it
// opens and back to where it came from when it closes, and Copy says what it did.
import { nextTick, onMounted, onUnmounted, ref, type Ref } from "vue";
import { clipboardAvailable } from "../components/codeBlockCopy";
import { MODAL_FOCUSABLE } from "../utils/focusTrap";
import { modalKeydownHandler } from "./useModalKeyboard";

const COPIED_NOTE_MS = 2500;

/** `manual`: the page has no clipboard, so the text is selected for the user's own copy key. */
export type CopyNote = "copied" | "manual";

interface CopyTextDialogOptions {
  /** The dialog's root, which keeps Tab inside and takes the keyboard when there is no box. */
  modalEl: Ref<HTMLElement | null>;
  box: Ref<HTMLTextAreaElement | undefined>;
  /** What Copy puts on the clipboard, or null when there is nothing to copy. */
  text: () => string | null;
  /** Which end of the text the reader starts at. */
  startAt: "top" | "bottom";
  onClose: () => void;
}

export interface CopyTextDialog {
  note: Ref<CopyNote | null>;
  copy: () => Promise<void>;
}

// Set both ways: Safari puts the caret at the end on focus and scrolls there.
function showEnd(box: HTMLTextAreaElement, end: "top" | "bottom"): void {
  const caret = end === "top" ? 0 : box.value.length;
  box.setSelectionRange(caret, caret);
  box.scrollTop = end === "top" ? 0 : box.scrollHeight;
}

export function useCopyTextDialog({ modalEl, box, text, startAt, onClose }: CopyTextDialogOptions): CopyTextDialog {
  const note = ref<CopyNote | null>(null);
  let noteTimer: ReturnType<typeof setTimeout> | undefined;

  const onKeydown = modalKeydownHandler({ modalEl, onClose, trapSelector: MODAL_FOCUSABLE });
  // Where the press came from, which can be a frame (the Preview's): the keyboard goes back there.
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  onMounted(async () => {
    document.addEventListener("keydown", onKeydown);
    await nextTick();
    if (!box.value) return modalEl.value?.focus();
    box.value.focus();
    showEnd(box.value, startAt);
  });
  onUnmounted(() => {
    document.removeEventListener("keydown", onKeydown);
    clearTimeout(noteTimer);
    opener?.focus();
  });

  // Without the Clipboard API (plain http from another machine) the text is selected for the user's
  // own copy key instead — the same fallback the cell's copy button uses.
  const copy = async (): Promise<void> => {
    const copied = text();
    if (copied === null) return;
    clearTimeout(noteTimer);
    try {
      if (!clipboardAvailable()) throw new Error("no clipboard");
      await navigator.clipboard.writeText(copied);
      note.value = "copied";
      noteTimer = setTimeout(() => (note.value = null), COPIED_NOTE_MS);
    } catch {
      note.value = "manual";
      box.value?.focus();
      box.value?.select();
    }
  };
  return { note, copy };
}

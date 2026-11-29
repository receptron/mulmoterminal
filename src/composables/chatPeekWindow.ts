// What the chat tells its cell about the window onto the terminal (dialogPeek.ts), and where the
// keyboard goes when that window closes.
//
// The cell opens the window for two reasons the chat is the one to know: the session waits on a
// screen the chat cannot draw, and the session has not started yet (sessionStarted.ts).
import { computed, watch, type Ref } from "vue";
import { useStillStarting } from "./sessionStarted";
import { sessionStarting } from "../components/chatStarting";

/** The chat's own `emit`, which is typed one event at a time. */
/** Whether the keyboard is `cell`'s to move: the focus is inside it, or nowhere in particular.
 *  Focus held by anything else (another cell's chat, a screen over the grid) is being typed into. */
export function keysAreWithin(cell: Element | null | undefined): boolean {
  const active = document.activeElement;
  return !active || active === document.body || cell?.contains(active) === true;
}

type Report = ((event: "dialog", open: boolean) => void) & ((event: "starting", on: boolean) => void);

interface ChatState {
  blockedOnScreen: Ref<boolean>;
  loaded: Ref<boolean>;
  transcriptStatus: Ref<string | null>;
  turns: Ref<readonly unknown[]>;
  /** The message box. */
  input: Ref<HTMLElement | null>;
}

export function useChatPeekWindow(
  props: { readonly sessionId: string | null; readonly peek?: boolean; readonly panelOver?: boolean },
  report: Report,
  chat: ChatState,
): void {
  const { blockedOnScreen } = chat;
  // Only from where the window put them: this cell's terminal, or nowhere. Keys that have gone to
  // another cell are being typed there, and keys on something else in this cell went to what was
  // opened over the chat (the Changes panel closes the window too, and must keep them).
  const focusBox = (): void => {
    if (props.panelOver) return;
    if (keysAreWithin(chat.input.value?.closest(".cell-inner")?.querySelector(".xterm"))) chat.input.value?.focus();
  };
  const noTurnYet = computed(() => sessionStarting(chat.loaded.value, chat.transcriptStatus.value, chat.turns.value.length));
  watch(
    blockedOnScreen,
    (open, was) => {
      report("dialog", open);
      // Answered while the window stays open for a session still starting: the keys come back.
      if (was && !open && props.peek) focusBox();
    },
    { immediate: true },
  );
  const starting = useStillStarting(() => props.sessionId, noTurnYet);
  watch(starting, (on) => report("starting", on), { immediate: true });
  // The window closing means the dialog was answered: the keyboard comes back to the message box.
  watch(
    () => props.peek,
    (now, was) => {
      if (was && !now) focusBox();
    },
  );
}

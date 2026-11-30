// The window the chat opens onto the terminal while the session waits on a dialog only the terminal
// can show: a permission prompt, a plan approval, the trust dialog, a login.
//
// The chat is drawn over the terminal, and the terminal stays where it is at the size it has. The
// window is that same xterm, lifted above the chat and clipped to the rows the dialog is on — not a
// second terminal, and nothing is resized, so the agent redraws nothing. Inside it the keys go to
// the real dialog, which is why no card has to be built per kind of prompt.
//
// The dialog is the last thing the agent drew, so the rows are the ones ending at the last line
// with anything on it. That is the bottom of the screen in a long session and near the top in one
// that has only just started.
import { onBeforeUnmount, ref, watch, type Ref } from "vue";
import { termOf } from "./useTerminalConnections";

/** How many rows the window shows. A permission prompt with its command fits; a long diff does not,
 *  and "Open terminal" is there for that. */
export const PEEK_ROWS = 16;
const MEASURE_MS = 400;

export interface RowBand {
  first: number;
  last: number;
}

/** The rows to show, from the screen's rows as text: the `max` rows ending at the last one that
 *  holds anything. A blank screen shows its top rows rather than nothing. */
export function peekBand(rows: readonly string[], max: number = PEEK_ROWS): RowBand {
  const used = rows.reduce((found, row, index) => (row.trim() === "" ? found : index), -1);
  const last = used < 0 ? Math.min(rows.length, max) - 1 : used;
  return { first: Math.max(0, last - max + 1), last };
}

export interface PeekFrame {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface Measured {
  screen: HTMLElement;
  rows: string[];
}

function measure(slotKey: string): Measured | null {
  const term = termOf(slotKey);
  const screen = term?.element?.querySelector<HTMLElement>(".xterm-screen");
  if (!term || !screen) return null;
  const buffer = term.buffer.active;
  // The dialog is on the newest page. A terminal left scrolled up would show, and have measured,
  // output from before it, so it is brought back down first; then what is read is what is lifted.
  if (buffer.viewportY !== buffer.baseY) term.scrollToBottom();
  const rows = Array.from({ length: term.rows }, (_unused, y) => buffer.getLine(buffer.viewportY + y)?.translateToString(true) ?? "");
  return { screen, rows };
}

const LIFTED = "20";

function lift(el: HTMLElement, clipTop: number, clipBottom: number): void {
  el.style.position = "relative";
  el.style.zIndex = LIFTED;
  el.style.clipPath = `inset(${clipTop}px 0 ${clipBottom}px 0)`;
}

function lower(el: HTMLElement | null | undefined): void {
  if (!el) return;
  el.style.position = "";
  el.style.zIndex = "";
  el.style.clipPath = "";
}

/** Lifts the slot's terminal above the chat while `open`, clipped to the dialog's rows, and reports
 *  where that window is inside `within` so a frame can be drawn around it. Null while closed, and
 *  while the terminal cannot be measured: the chat then says to open the terminal, as it always did. */
export function useDialogPeek(slotKey: string, open: Ref<boolean>, within: Ref<HTMLElement | null>): Ref<PeekFrame | null> {
  const frame = ref<PeekFrame | null>(null);
  let timer: ReturnType<typeof setInterval> | null = null;

  function place(): void {
    const measured = measure(slotKey);
    const lifted = termOf(slotKey)?.element;
    const box = within.value?.getBoundingClientRect();
    if (!measured || !lifted || !box || measured.rows.length === 0) {
      frame.value = null;
      return lower(lifted);
    }
    const { screen, rows } = measured;
    const rowHeight = screen.clientHeight / rows.length;
    const band = peekBand(rows);
    const screenBox = screen.getBoundingClientRect();
    const liftedBox = lifted.getBoundingClientRect();
    const top = screenBox.top + band.first * rowHeight;
    const height = (band.last - band.first + 1) * rowHeight;
    lift(lifted, top - liftedBox.top, liftedBox.bottom - (top + height));
    frame.value = { top: top - box.top, left: liftedBox.left - box.left, width: liftedBox.width, height };
  }

  function close(): void {
    if (timer !== null) clearInterval(timer);
    timer = null;
    lower(termOf(slotKey)?.element);
    frame.value = null;
  }

  watch(
    open,
    (now) => {
      close();
      if (!now) return;
      place();
      timer = setInterval(place, MEASURE_MS);
    },
    { immediate: true, flush: "post" },
  );
  onBeforeUnmount(close);
  return frame;
}

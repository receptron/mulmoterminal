// Whether a dialog that no hook has ended is nevertheless gone from the screen (#4225). Claude Code reports
// neither a denial nor an Esc on a permission request, and nothing that happened while no server was
// listening. Only a screen that was read and shows no menu says so; anything doubtful leaves it open. Pure.
import type { OpenDialog } from "../activity/open-dialogs.js";

export interface DialogClock {
  hostStartedMs: number;
  /** When anything was last typed into the session from here, or null. */
  lastWriteMs: number | null;
}

// By position, since numbers and the cursor mark are ordinary text too: an idle agent's last cursor mark is
// its input box, with any list it wrote above it and maybe a draft in it. A menu has choices below the cursor
// or, with the cursor on a choice, the one before it above; the button under a question's choices has no
// number. Looser than permissionPrompt.ts on purpose: that one decides where a key may be typed.
const FRAME = /^[\s│]+/u;
const CURSOR = /^[❯›>]/u;
const NUMBERED = /^(\d+)\. /u;
const MENU_BUTTON = /^(?:Submit|Next)[\s│]*$/u;

const numberOf = (label: string): number | null => {
  const digits = NUMBERED.exec(label)?.[1];
  return digits === undefined ? null : Number(digits);
};

function showsMenu(screen: string): boolean {
  const rows = screen.split("\n").map((line) => line.replace(FRAME, ""));
  const cursorAt = rows.findLastIndex((row) => CURSOR.test(row));
  const labels = rows.map((row) => row.replace(CURSOR, "").trimStart());
  const numbers = labels.map(numberOf);
  if (numbers.slice(cursorAt + 1).some((number) => number !== null)) return true;
  const above = numbers.slice(0, Math.max(cursorAt, 0)).filter((number) => number !== null);
  const atCursor = numbers[cursorAt] ?? null;
  if (atCursor !== null) return above.at(-1) === atCursor - 1;
  return above.length > 0 && MENU_BUTTON.test(labels[cursorAt] ?? "");
}

/** Whether the screen has a say. One nobody touched since this server heard it open is open. A dialog only a
 *  Notification announced has no screen measured, and its agent's next event ends it. */
export function screenDecides(dialog: OpenDialog, { hostStartedMs, lastWriteMs }: DialogClock): boolean {
  if (dialog.at < hostStartedMs) return dialog.kind === "question" || dialog.call !== undefined;
  return dialog.call !== undefined && lastWriteMs !== null && lastWriteMs >= dialog.at;
}

/** Null when the screen cannot tell. */
export function dismissedOn(screen: string | null): boolean | null {
  return screen === null || screen.trim() === "" ? null : !showsMenu(screen);
}

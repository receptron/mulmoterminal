// Whether a dialog that no hook has ended is nevertheless gone from the screen (#4225). Claude Code reports
// neither a denial nor an Esc, and nothing that happened while no server was
// listening. Only a screen that shows the agent's input box where the menu was says so; anything else, a menu cut
// off by a low window too, leaves it open. Pure.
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

type Shown = "menu" | "input" | "unclear";

// An input box is the last cursor mark with no choice at it: what a menu cut off at the top leaves can be a single
// choice, so a draft that reads like one is unclear too.
function shownOn(screen: string): Shown {
  const rows = screen.split("\n").map((line) => line.replace(FRAME, ""));
  const cursorAt = rows.findLastIndex((row) => CURSOR.test(row));
  const labels = rows.map((row) => row.replace(CURSOR, "").trimStart());
  const numbers = labels.map(numberOf);
  if (numbers.slice(cursorAt + 1).some((number) => number !== null)) return "menu";
  const above = numbers.slice(0, Math.max(cursorAt, 0)).filter((number) => number !== null);
  const atCursor = numbers[cursorAt] ?? null;
  if (atCursor !== null) return above.at(-1) === atCursor - 1 ? "menu" : "unclear";
  if (MENU_BUTTON.test(labels[cursorAt] ?? "")) return above.length > 0 ? "menu" : "unclear";
  return cursorAt === -1 ? "unclear" : "input";
}

/** Whether the screen has a say. One nobody touched since this server heard it open is open. A dialog only a
 *  Notification announced has no screen measured: it stays until a hook ends it. */
export function screenDecides(dialog: OpenDialog, { hostStartedMs, lastWriteMs }: DialogClock): boolean {
  if (dialog.kind !== "question" && dialog.call === undefined) return false;
  return dialog.at < hostStartedMs || (lastWriteMs !== null && lastWriteMs >= dialog.at);
}

/** Null when the screen cannot tell. */
export function dismissedOn(screen: string | null): boolean | null {
  const shown = screen === null ? "unclear" : shownOn(screen);
  return shown === "unclear" ? null : shown === "input";
}

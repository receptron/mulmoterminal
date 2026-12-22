// Whether a dialog that no hook has ended is nevertheless gone from the screen (#4225). Claude Code reports
// neither a denial nor an Esc on a permission request, and nothing that happened while no server was
// listening. Only a screen that was read and shows no menu says so; anything doubtful leaves it open. Pure.
import type { OpenDialog } from "../activity/open-dialogs.js";

export interface DialogClock {
  hostStartedMs: number;
  /** When anything was last typed into the session from here, or null. */
  lastWriteMs: number | null;
}

// A menu row, its frame aside. Looser than permissionPrompt.ts on purpose: that one decides where a key may be
// typed. A question's cursor can sit on a row with no number, so for one any numbered row will do.
const FRAME = /^[\s│]+/u;
const CURSOR = /^[❯›>]/u;
const NUMBERED = /^\d+\. /u;

function showsMenu(screen: string, needsCursor: boolean): boolean {
  return screen.split("\n").some((line) => {
    const row = line.replace(FRAME, "");
    const hasCursor = CURSOR.test(row);
    return (hasCursor || !needsCursor) && NUMBERED.test(hasCursor ? row.slice(1).trimStart() : row);
  });
}

/** Whether the screen has a say. One nobody touched since this server heard it open is open. A dialog only a
 *  Notification announced has no screen measured, and its agent's next event ends it. */
export function screenDecides(dialog: OpenDialog, { hostStartedMs, lastWriteMs }: DialogClock): boolean {
  if (dialog.at < hostStartedMs) return dialog.kind === "question" || dialog.call !== undefined;
  return dialog.call !== undefined && lastWriteMs !== null && lastWriteMs >= dialog.at;
}

export function dismissedOn(screen: string | null, dialog: OpenDialog): boolean {
  if (screen === null || screen.trim() === "") return false;
  return !showsMenu(screen, dialog.kind === "permission");
}

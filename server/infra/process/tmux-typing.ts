// What one run of tmux types into a pane by its name. A client's keys tmux converts for the program, and a buffer it
// writes as it is, so that is asked for here: the marks around a paste, and the form of a cursor key.
import { PASTE_END, PASTE_START } from "../../../common/bracketedPaste.js";
import type { Captured } from "./spawnCapture.js";
import type { WriteOutcome } from "./write-outcome.js";

const WRITTEN = "written";
const SAY_WRITTEN = `display-message -p ${WRITTEN}`;
const CURSOR_KEYS = ["A", "B", "C", "D"].map((letter) => `\x1b[${letter}`);

export interface TypingPlan {
  /** For tmux's stdin. */
  input: string;
  /** Arguments that fill the buffers. */
  load: string[];
  buffers: string[];
  /** The command where the pane takes keys. `flags` are paste-buffer's. */
  typeWith: (flags: string) => string;
  /** The command where it does not. */
  refuse: string;
}

const discard = (buffers: string[]): string => buffers.map((buffer) => `delete-buffer -b ${buffer}`).join(" ; ");
const setBuffer = (buffer: string, keys: string): string[] => ["set-buffer", "-b", buffer, keys, ";"];

function pastePlan(chunk: string, pasteAt: number, pane: string, buffer: string): TypingPlan {
  const keysBefore = chunk.slice(0, pasteAt);
  const before = `${buffer}-before`;
  const buffers = keysBefore === "" ? [buffer] : [before, buffer];
  // While history is shown tmux goes by that screen, on which nobody asked for the marks: a line break would then submit.
  const leaveMode = `copy-mode -q -t ${pane}`;
  return {
    input: chunk.slice(pasteAt + PASTE_START.length, -PASTE_END.length),
    load: [...(keysBefore === "" ? [] : setBuffer(before, keysBefore)), "load-buffer", "-b", buffer, "-", ";"],
    buffers,
    typeWith: (flags) =>
      [leaveMode, ...buffers.map((each) => `paste-buffer ${flags}${each === buffer ? " -p" : ""} -b ${each} -t ${pane}`), SAY_WRITTEN].join(" ; "),
    refuse: discard(buffers),
  };
}

function cursorKeyPlan(key: string, pane: string, buffer: string): TypingPlan {
  const application = `${buffer}-application`;
  const typeOne = (flags: string, typed: string, other: string) => `'paste-buffer ${flags} -b ${typed} -t ${pane} ; delete-buffer -b ${other}'`;
  return {
    input: key,
    load: [...setBuffer(application, key.replace("[", "O")), "load-buffer", "-b", buffer, "-", ";"],
    buffers: [application, buffer],
    typeWith: (flags) =>
      `if-shell -F -t ${pane} '#{keypad_cursor_flag}' ${typeOne(flags, application, buffer)} ${typeOne(flags, buffer, application)} ; ${SAY_WRITTEN}`,
    refuse: discard([application, buffer]),
  };
}

export function typingPlan(chunk: string, pane: string, buffer: string): TypingPlan {
  const pasteAt = chunk.indexOf(PASTE_START);
  if (pasteAt >= 0 && chunk.endsWith(PASTE_END)) return pastePlan(chunk, pasteAt, pane, buffer);
  if (CURSOR_KEYS.includes(chunk)) return cursorKeyPlan(chunk, pane, buffer);
  return {
    input: chunk,
    load: ["load-buffer", "-b", buffer, "-", ";"],
    buffers: [buffer],
    typeWith: (flags) => `paste-buffer ${flags} -b ${buffer} -t ${pane} ; ${SAY_WRITTEN}`,
    refuse: discard([buffer]),
  };
}

/** A tmux that ended without saying that it wrote did not write: it says so right after. One we stopped waiting for may
 *  have, whatever its status: it ends itself when it is told to. */
export function typingOutcome({ status, stdout, timedOut }: Captured): WriteOutcome {
  const hasWritten = stdout.trim() === WRITTEN;
  if (hasWritten && status === 0) return "written";
  return hasWritten || timedOut || status === null ? "unsure" : "refused";
}

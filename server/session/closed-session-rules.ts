// The log of the sessions the server closed (#4216). Pure: the state and the disk are in closed-sessions.ts.
import { SESSION_ID_RE } from "../config/env.js";

/** Each line brings its own line break, so a write cut short does not take the next one with it, and ends in a whole
 *  word, so that the piece it left is not read as something else. */
export const closedLine = (id: string): string => `\n${id} closed`;
export const openedLine = (id: string): string => `\n${id} opened`;

/** The sessions whose last line says they were closed. */
export function parseClosedLog(contents: string): Set<string> {
  const closed = new Set<string>();
  contents.split("\n").forEach((line) => {
    const [id = "", what, ...others] = line.trim().split(" ");
    if (!SESSION_ID_RE.test(id) || others.length > 0) return;
    if (what === "closed") closed.add(id);
    if (what === "opened") closed.delete(id);
  });
  return closed;
}

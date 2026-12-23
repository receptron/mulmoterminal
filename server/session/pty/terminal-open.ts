import type { IPty } from "node-pty";
import { isProcessAlive } from "../../agents/claude/claude-peer-registry.js";

// node-pty's own mark, off once its side of the terminal has closed: `write` still returns then, and `onExit` waits for a
// program that lives on without a terminal. One that is not there says nothing.
const isClosed = (term: object): boolean => "_writable" in term && term._writable === false;

/** What is written to `term` now can arrive. node-pty reports a failed write to nobody. */
export const isTerminalOpen = (term: Pick<IPty, "pid">): boolean => !isClosed(term) && isProcessAlive(term.pid);

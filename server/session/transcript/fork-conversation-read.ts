// Reads whether a forked transcript holds the conversation yet (fork-conversation.ts).
//
// Synchronous because its caller, transcriptIdOf, is read on every hook's publish. That costs one
// bounded read only while a fork is still empty: a transcript never loses its conversation, so a
// yes is remembered and the file is not read again.
import { closeSync, openSync, readSync } from "node:fs";
import { FORK_HEAD_WINDOW_BYTES, headHasConversation } from "./fork-conversation.js";

const confirmed = new Set<string>(); // transcript file paths

function readHead(file: string): { head: string; filledWindow: boolean } {
  const fd = openSync(file, "r");
  try {
    const buffer = Buffer.alloc(FORK_HEAD_WINDOW_BYTES);
    const bytesRead = readSync(fd, buffer, 0, FORK_HEAD_WINDOW_BYTES, 0);
    return { head: buffer.toString("utf8", 0, bytesRead), filledWindow: bytesRead === FORK_HEAD_WINDOW_BYTES };
  } finally {
    closeSync(fd);
  }
}

/** Whether the transcript at `file` holds a conversation. A missing or unreadable file does not:
 *  the fork has written nothing the cell could read. */
export function transcriptHasConversation(file: string): boolean {
  if (confirmed.has(file)) return true;
  try {
    const { head, filledWindow } = readHead(file);
    if (!headHasConversation(head, filledWindow)) return false;
  } catch {
    return false;
  }
  confirmed.add(file);
  return true;
}

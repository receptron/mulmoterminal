// The GET half of the GUI MCP endpoint: a stream an agent's MCP client holds open so it can be told
// its tool list changed (#3714). Requests stay stateless (one Server per POST); this stream carries
// nothing but `notifications/tools/list_changed`, and the client answers it with a fresh tools/list
// POST. Claude Code opens it without an Mcp-Session-Id, which stateless mode never hands out.
import type { Response } from "express";

// Idle SSE bodies are dropped by fetch clients after a few minutes; a comment line keeps one open.
const HEARTBEAT_MS = 25_000;

const LIST_CHANGED_EVENT = `event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/tools/list_changed" })}\n\n`;

const openStreams = new Set<Response>();

/** Hold `res` open as an event stream until the client goes away. */
export function holdToolListStream(res: Response): void {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" });
  res.write(": open\n\n");
  openStreams.add(res);
  const heartbeat = setInterval(() => res.write(": open\n\n"), HEARTBEAT_MS);
  heartbeat.unref();
  res.on("close", () => {
    clearInterval(heartbeat);
    openStreams.delete(res);
  });
}

/** Tell every open stream its tool list may have changed; returns how many were told. */
export function notifyToolListChanged(): number {
  openStreams.forEach((res) => res.write(LIST_CHANGED_EVENT));
  return openStreams.size;
}

export const openToolListStreamCount = (): number => openStreams.size;

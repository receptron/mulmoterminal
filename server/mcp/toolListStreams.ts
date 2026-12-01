// The GET half of the GUI MCP endpoint: a stream an agent's MCP client holds open so it can be told
// its tool list changed (#3714). Requests stay stateless (one Server per POST); this stream carries
// nothing but `notifications/tools/list_changed`, and the client answers it with a fresh tools/list
// POST. Claude Code opens it without an Mcp-Session-Id, which stateless mode never hands out.
import type { Response } from "express";

// Idle SSE bodies are dropped by fetch clients after a few minutes; a comment line keeps one open.
const HEARTBEAT_MS = 25_000;
// A cell holds one per MCP url it was given (the all-tools url, or up to one per group), and a
// reconnecting client can open the next before the old socket has closed; past this the oldest goes.
export const STREAMS_PER_SESSION = 8;
// Every stream holds a socket and a timer, and GET is not same-origin guarded, so the total is capped.
export const MAX_STREAMS = 256;

const LIST_CHANGED_EVENT = `event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/tools/list_changed" })}\n\n`;

interface HeldStream {
  sessionId: string;
  res: Response;
  heartbeat: ReturnType<typeof setInterval>;
}

// Insertion order is opening order, which is what "the oldest" below relies on.
const openStreams = new Set<HeldStream>();

const streamsOf = (sessionId: string): HeldStream[] => [...openStreams].filter((stream) => stream.sessionId === sessionId);

// Synchronous, so an evicted stream frees its place before the new one is admitted, and a reload
// never writes to a response that was already ended. Idempotent: `close` calls it again later.
function release(held: HeldStream): void {
  clearInterval(held.heartbeat);
  openStreams.delete(held);
}

function evict(held: HeldStream): void {
  release(held);
  held.res.end();
}

/** Hold `res` open as an event stream until the client goes away; 429 when the server holds too many. */
export function holdToolListStream(res: Response, sessionId: string): void {
  const own = streamsOf(sessionId);
  if (own.length >= STREAMS_PER_SESSION) own.slice(0, own.length - STREAMS_PER_SESSION + 1).forEach(evict);
  if (openStreams.size >= MAX_STREAMS) {
    res.status(429).json({ error: "too many open MCP streams" });
    return;
  }
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" });
  res.write(": open\n\n");
  const heartbeat = setInterval(() => res.write(": open\n\n"), HEARTBEAT_MS);
  heartbeat.unref();
  const held: HeldStream = { sessionId, res, heartbeat };
  openStreams.add(held);
  res.on("close", () => release(held));
}

/** Tell every open stream its tool list may have changed; returns how many were told. */
export function notifyToolListChanged(): number {
  openStreams.forEach(({ res }) => res.write(LIST_CHANGED_EVENT));
  return openStreams.size;
}

export const openToolListStreamCount = (): number => openStreams.size;

// The front door both routes that type a line into a live terminal share: a same-origin check of
// their own on top of the central gate, then the session and text read off the request.
import type { Request, Response } from "express";
import { requestOriginAllowed, type OriginPredicate } from "./same-origin-guard.js";

export type TypedTextRequest = { ok: true; sessionId: string; text: string } | { ok: false; status: number; error: string };
export type TypedText = Extract<TypedTextRequest, { ok: true }>;

const HTTP_FORBIDDEN = 403;

/** The session and text `read` takes off the request, or null once its refusal has been sent. */
export function admitTypedText(req: Request, res: Response, isAllowedOrigin: OriginPredicate, read: () => TypedTextRequest): TypedText | null {
  if (!requestOriginAllowed(req, isAllowedOrigin)) {
    res.status(HTTP_FORBIDDEN).end();
    return null;
  }
  const request = read();
  if (!request.ok) {
    res.status(request.status).json({ error: request.error });
    return null;
  }
  return request;
}

/** Whether the caller hung up: "close" also ends a response that was written. */
export function hangUpOf(res: Response): () => boolean {
  let isClosed = false;
  res.on("close", () => (isClosed = !res.writableEnded));
  return () => isClosed;
}

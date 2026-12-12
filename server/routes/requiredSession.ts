import type { Request, Response } from "express";
import { isRecord } from "../../common/isRecord.js";

/** The session a JSON body names as `session`, or "" when it names none. */
export const bodySession = (body: unknown): string => (isRecord(body) && typeof body.session === "string" ? body.session : "");

/** The session the request body names, or null once a 400 has answered a body that names none. */
export function requireBodySession(req: Request, res: Response): string | null {
  const session = bodySession(req.body);
  if (!session) {
    res.status(400).json({ error: "session is required" });
    return null;
  }
  return session;
}

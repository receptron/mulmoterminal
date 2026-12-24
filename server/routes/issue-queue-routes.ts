// The route behind manageIssueQueue (#4308). Host tool, before the plugin catch-all. The caller is the broker's header,
// an assertion rather than a credential (session-ask-routes.ts).
import type { Express } from "express";
import { SESSION_HEADER, sessionIdFromHeader } from "../backends/files/presentPathRoot.js";
import { isRecord } from "../../common/isRecord.js";
import { messageOf } from "../errors.js";
import type { IssueQueueOnHost } from "../queue/issue-queue.js";
import { parseStartRequest } from "./issueSessions.js";

const TOOL = "manageIssueQueue";
const ACTIONS_TEXT = "`action` must be add, list or drop.";

type AskedQueue = Pick<IssueQueueOnHost, "add" | "drop" | "list">;

async function answer(queue: AskedQueue, body: unknown, caller: string): Promise<string> {
  const action = isRecord(body) ? body.action : undefined;
  if (action === "list") return queue.list();
  if (action !== "add" && action !== "drop") return ACTIONS_TEXT;
  const request = parseStartRequest(body);
  if (!request.ok) return request.error;
  const { repo, issue, agent } = request;
  return action === "add" ? queue.add({ repo, issue, agent }, caller) : queue.drop({ repo, issue }, caller);
}

export function mountIssueQueueTool(app: Express, queue: AskedQueue): void {
  app.post(`/api/plugin/${TOOL}`, async (req, res) => {
    const caller = sessionIdFromHeader(req.get(SESSION_HEADER));
    if (!caller) return res.json({ message: `${TOOL} works only from a MulmoTerminal terminal.` });
    try {
      return res.json({ message: await answer(queue, req.body, caller) });
    } catch (err) {
      return res.json({ message: `${TOOL}: the queue could not be read or saved: ${messageOf(err)}` });
    }
  });
}

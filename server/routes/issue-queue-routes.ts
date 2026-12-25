// The routes of the issue queue (#4308): the agents' manageIssueQueue, and the user's buttons on the Overview.
// manageIssueQueue is a host tool, mounted before the plugin catch-all. Its caller is the broker's header,
// an assertion rather than a credential (session-ask-routes.ts).
import type { Express, Request } from "express";
import { SESSION_HEADER, sessionIdFromHeader } from "../backends/files/presentPathRoot.js";
import { isRecord } from "../../common/isRecord.js";
import { messageOf } from "../errors.js";
import type { IssueQueueOnHost } from "../queue/issue-queue.js";
import type { ImplementerConversation, IssueDecision, IssueRun, QueuedIssue, SaidOfIssue } from "../../common/issueQueue.js";
import { isIssueNumber } from "../../common/prPhase.js";
import { githubRepoName, isRepoEntry } from "../../common/repoEntry.js";
import { requestOriginAllowed } from "./same-origin-guard.js";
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

export type IssueQueuePage = Pick<IssueQueueOnHost, "items" | "startHeld" | "takeOut" | "markSeen">;

export interface IssueQueuePageDeps {
  queue: IssueQueuePage;
  /** What the implementer of that run left to go on with. */
  conversationOf: (agent: QueuedIssue["agent"], run: IssueRun) => Promise<ImplementerConversation>;
  isAllowedOrigin: Parameters<typeof requestOriginAllowed>[1];
}

const HTTP = { badRequest: 400, forbidden: 403, notFound: 404, conflict: 409, failed: 500 } as const;

const isRepoName = (repo: unknown): repo is string => typeof repo === "string" && isRepoEntry(repo) && githubRepoName(repo) === repo;

const readSaid = ({ body }: Request): SaidOfIssue | null =>
  isRecord(body) && isRepoName(body.repo) && isIssueNumber(body.issue) && typeof body.revision === "string"
    ? { repo: body.repo, issue: body.issue, revision: body.revision }
    : null;

function mountConversation(app: Express, { queue, conversationOf }: Pick<IssueQueuePageDeps, "queue" | "conversationOf">): void {
  app.get("/api/issue-queue/conversation", async (req, res) => {
    try {
      const item = (await queue.items()).find(({ run }) => run?.session === req.query.session);
      if (!item?.run) return res.status(HTTP.notFound).json({ error: "no issue of the queue has that session" });
      return res.json(await conversationOf(item.agent, item.run));
    } catch (err) {
      console.warn(`[issue-queue] could not look for a conversation: ${messageOf(err)}`);
      return res.status(HTTP.failed).json({ error: "the conversation could not be looked for" });
    }
  });
}

export function mountIssueQueuePage(app: Express, { queue, conversationOf, isAllowedOrigin }: IssueQueuePageDeps): void {
  mountConversation(app, { queue, conversationOf });
  const mount = (act: IssueDecision, apply: IssueQueuePage["startHeld"]): void => {
    app.post(`/api/issue-queue/${act}`, async (req, res) => {
      if (!requestOriginAllowed(req, isAllowedOrigin)) return res.status(HTTP.forbidden).end();
      const said = readSaid(req);
      if (!said) return res.status(HTTP.badRequest).json({ error: "a repository, an issue number and the revision it was seen at are required" });
      try {
        return (await apply(said)) ? res.json({ ok: true }) : res.status(HTTP.conflict).json({ error: "the issue is not in that state any more" });
      } catch (err) {
        console.warn(`[issue-queue] could not ${act} ${said.repo}#${said.issue}: ${messageOf(err)}`);
        return res.status(HTTP.failed).json({ error: "the queue could not be read or saved" });
      }
    });
  };
  mount("start", queue.startHeld);
  mount("drop", queue.takeOut);
  mount("seen", queue.markSeen);
}

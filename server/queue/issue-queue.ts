// The issue queue (#4308): what is asked of it, and its passes one after another.
import { canStartHeld, issueKey, type QueuedIssue } from "../../common/issueQueue.js";
import { messageOf } from "../errors.js";
import { createSavedMap, type SavedFile } from "../infra/fs/saved-map.js";
import type { IssueSession, StartRequest } from "../routes/issueSessions.js";
import { passOverQueue, type QueuePassDeps } from "./queue-pass.js";
import { addedText, admit, askerOf, dropRefusal, inOrder, letGo, listText, nameOf, restoredQueue, started } from "./queue-rules.js";

export interface IssueQueueDeps extends Omit<QueuePassDeps, "saved"> {
  file: SavedFile<QueuedIssue>;
  /** Another session of this server started it. */
  isStartedByAnother: (session: string) => boolean;
  /** Why no implementer could take an issue of this repository to merge, or null. */
  repoRefusal: (repo: string) => Promise<string | null>;
  now: () => number;
}

type IssueName = Pick<QueuedIssue, "repo" | "issue">;

export interface IssueQueueOnHost {
  /** Each answers what the asking agent is told. */
  add: (request: StartRequest, askedBy: string) => Promise<string>;
  drop: (issue: IssueName, askedBy: string) => Promise<string>;
  list: () => Promise<string>;
  /** The issues themselves, for the page. */
  items: () => Promise<QueuedIssue[]>;
  /** The user's own, from the page. False when it is not there to be started or taken out any more. */
  startHeld: (issue: IssueName) => Promise<boolean>;
  takeOut: (issue: IssueName) => Promise<boolean>;
  noteStarted: (entry: IssueSession, title: string | null) => void;
  /** Settles what ended and starts what is next. One at a time. */
  pass: () => Promise<void>;
  idle: () => Promise<void>;
}

export function createIssueQueue(deps: IssueQueueDeps): IssueQueueOnHost {
  const saved = createSavedMap<QueuedIssue>({ file: deps.file, restore: restoredQueue, unsaved: "[issue-queue] could not save what became of an issue" });
  let last: Promise<void> = Promise.resolve();
  const pass = (): Promise<void> => {
    last = last.then(() => passOverQueue({ ...deps, saved })).catch((err: unknown) => console.error(`[issue-queue] ${messageOf(err)}`));
    return last;
  };
  const askedBy = (items: ReadonlyMap<string, QueuedIssue>, session: string) => askerOf(items, session, deps.isStartedByAnother(session));
  return {
    pass,
    idle: saved.idle,
    list: async () => listText(await saved.current()),
    items: async () => inOrder(await saved.current()),
    async startHeld(issue) {
      const isLetGo = await saved.change((items) => {
        const item = items.get(issueKey(issue));
        if (!item || !canStartHeld(item)) return false;
        items.set(issueKey(issue), letGo(item));
        return true;
      });
      if (isLetGo) void pass();
      return isLetGo;
    },
    takeOut: (issue) => saved.change((items) => dropRefusal(issue, { kind: "user" }, items.get(issueKey(issue))) === null && items.delete(issueKey(issue))),
    noteStarted: (entry, title) => {
      void saved.record((items) => started(items, entry, title));
    },
    async add(request, session) {
      const [facts, refusal] = await Promise.all([deps.factsOf(request.repo, request.issue), deps.repoRefusal(request.repo)]);
      if (refusal !== null) return refusal;
      const admission = await saved.change((items) => {
        const admitted = admit(request, askedBy(items, session), { facts, existing: items.get(issueKey(request)), nowMs: deps.now() });
        if (admitted.ok) items.set(issueKey(request), admitted.item);
        return admitted;
      });
      if (!admission.ok) return admission.error;
      void pass();
      return addedText(admission.item);
    },
    drop: (issue, session) =>
      saved.change((items) => {
        const refusal = dropRefusal(issue, askedBy(items, session), items.get(issueKey(issue)));
        if (refusal === null) items.delete(issueKey(issue));
        return refusal ?? `${nameOf(issue)} is out of the queue.`;
      }),
  };
}

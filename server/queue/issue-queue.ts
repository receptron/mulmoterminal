// The issue queue (#4308): what is asked of it, and its passes one after another.
import { issueKey, type QueuedIssue } from "../../common/issueQueue.js";
import { messageOf } from "../errors.js";
import { createSavedMap, type SavedFile } from "../infra/fs/saved-map.js";
import type { IssueSession, StartRequest } from "../routes/issueSessions.js";
import { passOverQueue, type QueuePassDeps } from "./queue-pass.js";
import { addedText, admit, askerOf, dropRefusal, listText, nameOf, restoredQueue, started } from "./queue-rules.js";

export interface IssueQueueDeps extends Omit<QueuePassDeps, "saved"> {
  file: SavedFile<QueuedIssue>;
  /** Another session of this server started it. */
  isStartedByAnother: (session: string) => boolean;
  /** Why no implementer could take an issue of this repository to merge, or null. */
  repoRefusal: (repo: string) => Promise<string | null>;
  now: () => number;
}

export interface IssueQueueOnHost {
  /** Each answers what the asking agent is told. */
  add: (request: StartRequest, askedBy: string) => Promise<string>;
  drop: (issue: { repo: string; issue: number }, askedBy: string) => Promise<string>;
  list: () => Promise<string>;
  noteStarted: (entry: IssueSession) => void;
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
    noteStarted: (entry) => {
      void saved.record((items) => started(items, entry));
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

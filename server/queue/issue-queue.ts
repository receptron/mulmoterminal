// The issue queue (#4308): what is asked of it, and its passes one after another.
import { canStartHeld, issueKey, type QueuedIssue } from "../../common/issueQueue.js";
import { messageOf } from "../errors.js";
import { createSavedMap, type SavedFile, type SavedMap } from "../infra/fs/saved-map.js";
import type { IssueSession, IssueSessionEnd, StartRequest } from "../routes/issueSessions.js";
import { follow, passOverQueue, type QueuePassDeps } from "./queue-pass.js";
import {
  addedText,
  admit,
  askerOf,
  claimed,
  dropRefusal,
  ended,
  inOrder,
  letGo,
  listText,
  nameOf,
  restoredQueue,
  startFailed,
  started,
  type Asker,
} from "./queue-rules.js";

export interface IssueQueueDeps extends Omit<QueuePassDeps, "saved" | "isStopping"> {
  file: SavedFile<QueuedIssue>;
  /** Looks again which sessions run; false when that cannot be told now. */
  lookAtSessions: () => Promise<boolean>;
  /** Another session of this server, or the queue, started it: it does not speak for the user. */
  isStartedByAnother: (session: string) => Promise<boolean>;
  now: () => number;
}

/** What becomes of a start that was saved before it was made. */
export interface StartClaim {
  started: (entry: IssueSession, title: string | null) => Promise<void>;
  failed: (why: string) => Promise<void>;
}

/** What a start of an implementer, by the queue or by startIssueSession, goes through. */
export interface StartRecords {
  /** Why nothing can be started yet, or null once the implementers of the server before this one are followed. */
  notReady: () => Promise<string | null>;
  /** Saved first, so that a server that stops in the middle does not start it twice. Null when the issue is not as it was
   *  `seen` any more; rejects when it cannot be saved. */
  claim: (request: StartRequest, seen?: QueuedIssue) => Promise<StartClaim | null>;
}

type IssueName = Pick<QueuedIssue, "repo" | "issue">;

export interface IssueQueueOnHost extends StartRecords {
  /** The implementers of the server before this one are followed. */
  isRecovered: () => boolean;
  /** Each answers what the asking agent is told. */
  add: (request: StartRequest, askedBy: string) => Promise<string>;
  drop: (issue: IssueName, askedBy: string) => Promise<string>;
  list: () => Promise<string>;
  /** The issues themselves, for the page. */
  items: () => Promise<QueuedIssue[]>;
  /** The user's own, from the page. False when it is not there to be started or taken out any more. */
  startHeld: (issue: IssueName) => Promise<boolean>;
  takeOut: (issue: IssueName) => Promise<boolean>;
  /** The watch saw how the pull request of an implementer ended. */
  noteEnded: (entry: IssueSession, end: IssueSessionEnd) => void;
  /** Settles what ended and starts what is next. One at a time. */
  pass: () => Promise<void>;
  idle: () => Promise<void>;
  /** Starts nothing more, and resolves once what is under way is saved. */
  stop: () => Promise<void>;
}

const NOT_KNOWN = "MulmoTerminal cannot tell yet which implementers are still running, so it starts none. Try again in a moment.";

function recovery(deps: IssueQueueDeps, saved: SavedMap<QueuedIssue>): Pick<IssueQueueOnHost, "notReady" | "isRecovered"> {
  let isRecovered = false;
  const notReady = async (): Promise<string | null> => {
    if (!(await deps.lookAtSessions())) return NOT_KNOWN;
    const items = await saved.current();
    if (isRecovered) return null;
    isRecovered = true;
    // Those that ended meanwhile too: the watch tells their starters and closes what they left.
    items.forEach((item) => item.state === "running" && follow(deps, item));
    return null;
  };
  return { notReady, isRecovered: () => isRecovered };
}

const claimer =
  ({ now }: IssueQueueDeps, saved: SavedMap<QueuedIssue>): StartRecords["claim"] =>
  async (request, seen) => {
    const key = issueKey(request);
    const made = await saved.change((items) => {
      const known = items.get(key);
      if (seen !== undefined && known !== seen) return null;
      const item = claimed(request, known, now());
      items.set(key, item);
      return { item, known };
    });
    if (made === null) return null;
    const { item, known } = made;
    return {
      started: (entry, title) =>
        saved.record((items) => {
          items.set(key, started(item, entry, title));
        }),
      failed: (why) =>
        saved.record((items) => {
          if (known === undefined) items.delete(key);
          else items.set(key, known.state === "queued" ? startFailed(known, why) : known);
        }),
    };
  };

export function createIssueQueue(deps: IssueQueueDeps): IssueQueueOnHost {
  const saved = createSavedMap<QueuedIssue>({ file: deps.file, restore: restoredQueue, unsaved: "[issue-queue] could not save what became of an issue" });
  const recovered = recovery(deps, saved);
  let isStopping = false;
  const notReady = async (): Promise<string | null> => (isStopping ? "MulmoTerminal is stopping." : recovered.notReady());
  let last: Promise<void> = Promise.resolve();
  const onePass = async (): Promise<void> => {
    if ((await notReady()) !== null) return;
    await passOverQueue({ ...deps, saved, isStopping: () => isStopping });
  };
  const pass = (): Promise<void> => {
    last = last.then(onePass).catch((err: unknown) => console.error(`[issue-queue] ${messageOf(err)}`));
    return last;
  };
  const askedBy = async (session: string): Promise<(items: ReadonlyMap<string, QueuedIssue>) => Asker> => {
    const isStartedByAnother = await deps.isStartedByAnother(session);
    return (items) => askerOf(items, session, isStartedByAnother);
  };
  return {
    pass,
    notReady,
    isRecovered: recovered.isRecovered,
    claim: claimer(deps, saved),
    idle: saved.idle,
    async stop() {
      isStopping = true;
      await last;
      await saved.idle();
    },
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
    noteEnded: (entry, end) => {
      const note = saved.record((items) => {
        const item = items.get(issueKey(entry));
        if (item?.state === "running" && item.run?.session === entry.session) items.set(issueKey(entry), ended(item, end));
      });
      note.catch((err: unknown) => console.error(`[issue-queue] could not note how ${nameOf(entry)} ended: ${messageOf(err)}`));
    },
    async add(request, session) {
      const [facts, refusal, asker] = await Promise.all([deps.factsOf(request.repo, request.issue), deps.repoRefusal(request.repo), askedBy(session)]);
      if (refusal !== null) return refusal;
      const admission = await saved.change((items) => {
        const admitted = admit(request, asker(items), { facts, existing: items.get(issueKey(request)), nowMs: deps.now() });
        if (admitted.ok) items.set(issueKey(request), admitted.item);
        return admitted;
      });
      if (!admission.ok) return admission.error;
      void pass();
      return addedText(admission.item);
    },
    async drop(issue, session) {
      const asker = await askedBy(session);
      return saved.change((items) => {
        const refusal = dropRefusal(issue, asker(items), items.get(issueKey(issue)));
        if (refusal === null) items.delete(issueKey(issue));
        return refusal ?? `${nameOf(issue)} is out of the queue.`;
      });
    },
  };
}

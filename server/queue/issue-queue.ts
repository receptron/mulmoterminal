// The issue queue (#4308): what is asked of it, and its passes one after another.
import { issueKey, type IssueRun, type QueuedIssue } from "../../common/issueQueue.js";
import { messageOf } from "../errors.js";
import { createSavedMap, type SavedFile, type SavedMap } from "../infra/fs/saved-map.js";
import type { IssueSession, IssueSessionEnd, StartRequest } from "../routes/issueSessions.js";
import { createClaims, STOPPING, type ClaimDeps, type StartRecords } from "./start-claims.js";
import { follow, passOverQueue, type QueuePassDeps } from "./queue-pass.js";
import {
  addedText,
  admit,
  askerOf,
  dropRefusal,
  ended,
  listText,
  nameOf,
  restoredQueue,
  takenStock,
  type Admission,
  cleanedUp,
  implementerIn,
} from "./queue-rules.js";

export interface IssueQueueDeps extends Omit<QueuePassDeps, "saved" | "isStopping">, Omit<ClaimDeps, "sessions"> {
  file: SavedFile<QueuedIssue>;
  /** Looks again which sessions run; false when that cannot be told now. */
  lookAtSessions: () => Promise<boolean>;
  /** Sees to it that the session of an earlier server gets its cell, unless it had one. */
  showAgain: (run: IssueRun, agent: QueuedIssue["agent"]) => Promise<void>;
  /** Why no implementer could take an issue of this repository to merge, or null. */
  repoRefusal: (repo: string) => Promise<string | null>;
}

export interface IssueQueueOnHost extends StartRecords {
  /** The implementers of the server before this one are followed. */
  isRecovered: () => boolean;
  /** Each answers what the asking agent is told. */
  add: (request: StartRequest, askedBy: string) => Promise<string>;
  drop: (issue: { repo: string; issue: number }, askedBy: string) => Promise<string>;
  list: () => Promise<string>;
  /** The watch saw how the pull request of an implementer ended. */
  noteEnded: (entry: IssueSession, end: IssueSessionEnd) => void;
  /** What the implementer leaves was closed, but for what `left` says, which the user reads in the list. */
  noteClosed: (entry: IssueSession, left: string | null) => void;
  /** The implementer whose session `holds`, unless its issue is done. */
  implementerThat: (holds: (session: string) => boolean) => Promise<string | null>;
  /** Settles what ended and starts what is next. One at a time. */
  pass: () => Promise<void>;
  idle: () => Promise<void>;
  /** Starts nothing more, and resolves once what is under way is saved. */
  stop: () => Promise<void>;
}

const NOT_KNOWN = "MulmoTerminal cannot tell yet which implementers are still running. Try again in a moment.";

/** It was seen to have ended, and the user has opened it again. */
const isBack = ({ sessions, isRunning }: IssueQueueDeps, { run }: QueuedIssue): boolean =>
  run !== null && sessions.get(run.session)?.finished === "ended" && isRunning(run.session);

function showRunning(deps: IssueQueueDeps, { run, agent }: QueuedIssue): void {
  if (run === null || !deps.isRunning(run.session)) return;
  deps.showAgain(run, agent).catch((err: unknown) => console.error(`[issue-queue] session ${run.session} may get no cell: ${messageOf(err)}`));
}

function recovery(deps: IssueQueueDeps, saved: SavedMap<QueuedIssue>, isStopping: () => boolean): Pick<IssueQueueOnHost, "notReady" | "isRecovered"> {
  let isRecovered = false;
  const notReady = async (): Promise<string | null> => {
    if (!(await deps.lookAtSessions())) return NOT_KNOWN;
    if (isStopping()) return STOPPING;
    await saved.record((items) => {
      const isFirst = !isRecovered;
      isRecovered = true;
      if (isFirst) items.forEach(({ run }) => run && deps.noteRecorded(run.session));
      [...items].forEach(([key, item]) => {
        if (deps.closing.has(key)) return;
        const now = takenStock(item, deps.isRunning, isFirst);
        items.set(key, now);
        // At first those that ended meanwhile too: the watch tells their starters and closes what they left.
        const isRunning = now.state === "running";
        if (isFirst ? !isRunning && !now.isClosePending : !isRunning || (now === item && !isBack(deps, now))) return;
        follow(deps, now);
        if (isFirst && isRunning) showRunning(deps, now);
      });
    });
    return null;
  };
  return { notReady, isRecovered: () => isRecovered };
}

const noter =
  (saved: SavedMap<QueuedIssue>) =>
  (entry: IssueSession, change: (item: QueuedIssue) => QueuedIssue): void => {
    const noted = saved.record((items) => {
      const item = items.get(issueKey(entry));
      if (item?.run?.session === entry.session) items.set(issueKey(entry), change(item));
    });
    noted.catch((err: unknown) => console.error(`[issue-queue] could not note what became of ${nameOf(entry)}: ${messageOf(err)}`));
  };

export function createIssueQueue(deps: IssueQueueDeps): IssueQueueOnHost {
  const saved = createSavedMap<QueuedIssue>({ file: deps.file, restore: restoredQueue, unsaved: "[issue-queue] could not save what became of an issue" });
  const note = noter(saved);
  let isStopping = false;
  const recovered = recovery(deps, saved, () => isStopping);
  const claims = createClaims(deps, saved, () => isStopping);
  const notReady = async (): Promise<string | null> => (isStopping ? STOPPING : recovered.notReady());
  let last: Promise<void> = Promise.resolve();
  const onePass = async (): Promise<void> => {
    if ((await notReady()) !== null) return;
    await passOverQueue({ ...deps, saved, isStopping: () => isStopping });
  };
  const pass = (): Promise<void> => {
    last = last.then(onePass).catch((err: unknown) => console.error(`[issue-queue] ${messageOf(err)}`));
    return last;
  };
  return {
    pass,
    notReady,
    isRecovered: recovered.isRecovered,
    claim: claims.claim,
    idle: saved.idle,
    async stop() {
      isStopping = true;
      await last;
      // What was asked for before is claimed or refused by then, and nothing is claimed after it.
      await saved.idle();
      await claims.settled();
      await saved.idle();
    },
    list: async () => listText(await saved.current()),
    noteEnded: (entry, end) => note(entry, (item) => (item.state === "running" ? { ...ended(item, end), isClosePending: true } : item)),
    noteClosed: (entry, left) => note(entry, (item) => cleanedUp(item, left)),
    implementerThat: async (holds) => implementerIn(await saved.current(), holds),
    async add(request, session) {
      // Whatever it says: an implementer the user opened again asks as one.
      await notReady();
      const [facts, refusal, isUsers] = await Promise.all([deps.factsOf(request.repo, request.issue), deps.repoRefusal(request.repo), deps.isUsers(session)]);
      if (refusal !== null) return refusal;
      const admission = await saved.change((items): Admission => {
        if (isStopping) return { ok: false, error: STOPPING };
        const admitted = admit(request, askerOf(items, session, isUsers), { facts, existing: items.get(issueKey(request)), nowMs: deps.now() });
        if (admitted.ok) items.set(issueKey(request), admitted.item);
        return admitted;
      });
      if (!admission.ok) return admission.error;
      void pass();
      return addedText(admission.item);
    },
    async drop(issue, session) {
      const unknown = await notReady();
      if (unknown !== null) return unknown;
      const isUsers = await deps.isUsers(session);
      return saved.change((items) => {
        const refusal = isStopping ? STOPPING : dropRefusal(issue, askerOf(items, session, isUsers), items.get(issueKey(issue)));
        if (refusal === null) items.delete(issueKey(issue));
        return refusal ?? `${nameOf(issue)} is out of the queue.`;
      });
    },
  };
}

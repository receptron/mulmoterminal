// The issue queue (#4308): what is asked of it, and its passes one after another.
import { canStartHeld, needsUser, issueKey, type IssueRun, type QueuedIssue } from "../../common/issueQueue.js";
import { messageOf } from "../errors.js";
import { createSavedMap, type SavedFile, type SavedMap } from "../infra/fs/saved-map.js";
import type { IssueSession, StartRequest } from "../routes/issueSessions.js";
import { askedDuring, createClaims, STOPPING, type ClaimDeps, type Claims, type StartRecords } from "./start-claims.js";
import { follow, passOverQueue, type QueuePassDeps } from "./queue-pass.js";
import {
  addedText,
  admit,
  askerOf,
  dropRefusal,
  ended,
  closed,
  inOrder,
  letGo,
  seen,
  listText,
  nameOf,
  restoredQueue,
  restored,
  type Admission,
} from "./queue-rules.js";

export interface IssueQueueDeps extends Omit<QueuePassDeps, "saved" | "isStopping">, ClaimDeps {
  file: SavedFile<QueuedIssue>;
  /** Looks again which sessions run; false when that cannot be told now. */
  lookAtSessions: () => Promise<boolean>;
  /** Sees to it that the session of an earlier server gets its cell, unless it had one. */
  showAgain: (run: IssueRun, agent: QueuedIssue["agent"]) => Promise<void>;
  /** Why no implementer could take an issue of this repository to merge, or null. */
  repoRefusal: (repo: string) => Promise<string | null>;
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
  markSeen: (issue: IssueName) => Promise<boolean>;
  /** The session of an implementer ended before its pull request did: it is the user's from then on. False when this server
   *  stops: the next one looks what became of it, and tells of it. */
  noteEnded: (entry: IssueSession) => Promise<boolean>;
  /** An implementer was closed, but for what `left` says, which the user reads in the list: only then its issue is settled. */
  noteClosed: (entry: IssueSession, left: string | null) => Promise<void>;
  /** Looks at what stopped, and starts what is next. One at a time. */
  pass: () => Promise<void>;
  idle: () => Promise<void>;
  /** Starts nothing more, and resolves once what is under way is saved. */
  stop: () => Promise<void>;
}

/** They stay for as long as the user leaves them, so GitHub is asked about them seldom. */
export const STOPPED_LOOK_INTERVAL_MS = 600_000;

const NOT_KNOWN = "MulmoTerminal cannot tell yet which implementers are still running. Try again in a moment.";

function showRunning(deps: IssueQueueDeps, { run, agent }: QueuedIssue): void {
  if (run === null || !deps.isRunning(run.session)) return;
  deps.showAgain(run, agent).catch((err: unknown) => console.error(`[issue-queue] session ${run.session} may get no cell: ${messageOf(err)}`));
}

function recovery(deps: IssueQueueDeps, saved: SavedMap<QueuedIssue>, isStopping: () => boolean): Pick<IssueQueueOnHost, "notReady" | "isRecovered"> {
  let isRecovered = false;
  const notReady = async (): Promise<string | null> => {
    if (!(await deps.lookAtSessions())) return NOT_KNOWN;
    if (isStopping()) return STOPPING;
    if (isRecovered) return null;
    await saved.record((items) => {
      if (isRecovered) return;
      isRecovered = true;
      items.forEach(({ run }) => run && deps.noteRecorded(run.session));
      [...items].forEach(([key, item]) => {
        const now = restored(item, deps.isRunning);
        items.set(key, now);
        // Those that ended meanwhile too: the watch tells their starters and closes what they left.
        if (now.state !== "running") return;
        follow(deps, now);
        showRunning(deps, now);
      });
    });
    return null;
  };
  return { notReady, isRecovered: () => isRecovered };
}

function every(intervalMs: number, now: () => number): () => boolean {
  let lastMs = -Infinity;
  return () => {
    const isDue = now() - lastMs >= intervalMs;
    if (isDue) lastMs = now();
    return isDue;
  };
}

/** What becomes of an implementer, noted for its issue. */
function notes(saved: SavedMap<QueuedIssue>, isStopping: () => boolean): Pick<IssueQueueOnHost, "noteEnded" | "noteClosed"> {
  const note = (entry: IssueSession, change: (item: QueuedIssue) => QueuedIssue): Promise<void> => {
    const noted = saved.record((items) => {
      const item = items.get(issueKey(entry));
      if (item?.run?.session === entry.session) items.set(issueKey(entry), change(item));
    });
    return noted.catch((err: unknown) => console.error(`[issue-queue] could not note what became of ${nameOf(entry)}: ${messageOf(err)}`));
  };
  return {
    async noteEnded(entry) {
      // A server that stops takes sessions with it.
      let isLeftOpen = isStopping();
      await note(entry, (item) => {
        isLeftOpen = isStopping();
        return item.state === "running" && !isLeftOpen ? ended(item, "ended", item.detail) : item;
      });
      return !isLeftOpen;
    },
    noteClosed: (entry, left) => {
      const end = entry.finished;
      return note(entry, (item) => closed(item, end, left));
    },
  };
}

/** What the user does with the issues on the page. */
function pageActions(
  saved: SavedMap<QueuedIssue>,
  recovered: { notReady: () => Promise<string | null>; isStopping: () => boolean },
  startNext: () => void,
): Pick<IssueQueueOnHost, "items" | "startHeld" | "takeOut" | "markSeen"> {
  return {
    items: async () => inOrder(await saved.current()),
    async startHeld(issue) {
      await recovered.notReady();
      const isLetGo = await saved.change((items) => {
        const item = items.get(issueKey(issue));
        if (recovered.isStopping() || !item || !canStartHeld(item)) return false;
        items.set(issueKey(issue), letGo(item));
        return true;
      });
      if (isLetGo) startNext();
      return isLetGo;
    },
    async takeOut(issue) {
      await recovered.notReady();
      return saved.change((items) => {
        if (recovered.isStopping() || dropRefusal(issue, { kind: "user" }, items.get(issueKey(issue))) !== null) return false;
        return items.delete(issueKey(issue));
      });
    },
    markSeen: (issue) =>
      saved.change((items) => {
        const item = items.get(issueKey(issue));
        if (recovered.isStopping() || item?.state !== "running" || !needsUser(item)) return false;
        items.set(issueKey(issue), seen(item));
        return true;
      }),
  };
}

async function allSaved(saved: SavedMap<QueuedIssue>, claims: Claims): Promise<void> {
  // What was asked for before is claimed or refused by then, and nothing is claimed after it.
  await saved.idle();
  await claims.settled();
  // What could not be saved before is tried once more.
  await saved.record(() => undefined).catch(() => undefined);
}

export function createIssueQueue(deps: IssueQueueDeps): IssueQueueOnHost {
  const saved = createSavedMap<QueuedIssue>({ file: deps.file, restore: restoredQueue, unsaved: "[issue-queue] could not save what became of an issue" });
  let isStopping = false;
  const isLookDue = every(STOPPED_LOOK_INTERVAL_MS, deps.now);
  const recovered = recovery(deps, saved, () => isStopping);
  const claims = createClaims(deps, saved, () => isStopping);
  const notReady = async (): Promise<string | null> => (isStopping ? STOPPING : recovered.notReady());
  let last = Promise.resolve();
  const onePass = async (): Promise<void> => {
    if ((await notReady()) !== null) return;
    await passOverQueue({ ...deps, saved, isStopping: () => isStopping }, isLookDue());
  };
  const pass = (): Promise<void> => {
    last = last.then(onePass).catch((err: unknown) => console.error(`[issue-queue] ${messageOf(err)}`));
    return last;
  };
  return {
    pass,
    notReady,
    isRecovered: recovered.isRecovered,
    ...{ claim: claims.claim, workOf: claims.workOf, ...notes(saved, () => isStopping) },
    idle: saved.idle,
    async stop() {
      isStopping = true;
      await last;
      await allSaved(saved, claims);
    },
    list: async () => listText(await saved.current()),
    ...pageActions(saved, { notReady, isStopping: () => isStopping }, () => void pass()),
    async add(request, session) {
      const { work } = await askedDuring({ workOf: claims.workOf, notReady }, session);
      const [facts, refusal, isUsers] = await Promise.all([deps.factsOf(request.repo, request.issue), deps.repoRefusal(request.repo), deps.isUsers(session)]);
      if (refusal !== null) return refusal;
      const admission = await saved.change((items): Admission => {
        if (isStopping) return { ok: false, error: STOPPING };
        const admitted = admit(request, askerOf(items, session, { isUsers, work }), { facts, existing: items.get(issueKey(request)), nowMs: deps.now() });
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
        const refusal = isStopping ? STOPPING : dropRefusal(issue, askerOf(items, session, { isUsers }), items.get(issueKey(issue)));
        if (refusal === null) items.delete(issueKey(issue));
        return refusal ?? `${nameOf(issue)} is out of the queue.`;
      });
    },
  };
}

// The issue queue (#4308): what is asked of it, and its passes one after another.
import { isGoOnOffered, isStartOffered, needsUser, issueKey, revisionOf, type SaidOfIssue, type IssueRun, type QueuedIssue } from "../../common/issueQueue.js";
import { messageOf } from "../errors.js";
import { createSavedMap, type SavedFile, type SavedMap } from "../infra/fs/saved-map.js";
import { isSameRealPath } from "../infra/fs/canonical-path.js";
import type { IssueSession, StartRequest } from "../routes/issueSessions.js";
import { askedDuring, createClaims, STOPPING, type ClaimDeps, type Claims, type StartRecords } from "./start-claims.js";
import { createStoppedLooks } from "./stopped-looks.js";
import { follow, passOverQueue, tellStarter, type QueuePassDeps } from "./queue-pass.js";
import {
  addedText,
  admit,
  askerOf,
  dropRefusal,
  followed,
  settlingText,
  ended,
  closed,
  inOrder,
  isToGoOn,
  letGo,
  seen,
  listText,
  nameOf,
  restoredQueue,
  restored,
  type Admission,
  put,
} from "./queue-rules.js";

export interface IssueQueueDeps extends Omit<QueuePassDeps, "saved" | "isStopping" | "settling">, ClaimDeps {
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
  /** The user's own, from the page. False when it is not as they saw it any more. */
  startHeld: (said: SaidOfIssue) => Promise<boolean>;
  takeOut: (said: SaidOfIssue) => Promise<boolean>;
  markSeen: (said: SaidOfIssue) => Promise<boolean>;
  /** The session of an implementer ended before its pull request did: it is the user's from then on. False when this server
   *  stops: the next one looks what became of it, and tells of it. */
  noteEnded: (entry: IssueSession) => Promise<boolean>;
  /** An implementer was closed, but for what `left` says, which the user reads in the list: only then its issue is settled. */
  noteClosed: (entry: IssueSession, left: string | null) => Promise<void>;
  /** Its work is about to go on in that session. */
  goesOnIn: (session: string) => Promise<boolean>;
  /** It is about to go on in that session, or may be, as long as it is not known which of them still run. */
  mayComeBack: (session: string) => Promise<boolean>;
  /** The work of an implementer after this one is in its worktree, and is not done. */
  isWorktreeNeeded: (entry: IssueSession) => Promise<boolean>;
  /** Starts what is next, and looks at what stopped. One at a time. */
  pass: () => Promise<void>;
  idle: () => Promise<void>;
  /** Starts nothing more, and resolves once what is under way is saved. */
  stop: () => Promise<void>;
}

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

function comingBack(saved: SavedMap<QueuedIssue>, isRecovered: () => boolean): Pick<IssueQueueOnHost, "goesOnIn" | "mayComeBack"> {
  const isOneIn = async (session: string, isSo: (item: QueuedIssue) => boolean): Promise<boolean> =>
    [...(await saved.current()).values()].some((item) => item.run?.session === session && isSo(item));
  const goesOn = (item: QueuedIssue): boolean => isToGoOn(item) || item.state === "starting";
  return {
    goesOnIn: (session) => isOneIn(session, goesOn),
    mayComeBack: (session) => isOneIn(session, (item) => goesOn(item) || (item.state === "running" && !isRecovered())),
  };
}

/** What becomes of an implementer, noted for its issue. */
function notes(saved: SavedMap<QueuedIssue>, isStopping: () => boolean): Pick<IssueQueueOnHost, "noteEnded" | "noteClosed"> {
  const note = (entry: IssueSession, change: (item: QueuedIssue) => QueuedIssue): Promise<void> => {
    const noted = saved.record((items) => {
      const item = items.get(issueKey(entry));
      if (item?.run?.session === entry.session) put(items, change(item));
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
  /** Only on the issue as the user saw it. `next` is null when it leaves the queue. */
  const decide = (said: SaidOfIssue, isOffered: (item: QueuedIssue) => boolean, next: (item: QueuedIssue) => QueuedIssue | null): Promise<boolean> =>
    saved.change((items) => {
      const key = issueKey(said);
      const item = items.get(key);
      if (recovered.isStopping() || !item || revisionOf(item) !== said.revision || !isOffered(item)) return false;
      const after = next(item);
      if (after === null) items.delete(key);
      else items.set(key, after);
      return true;
    });
  return {
    items: async () => inOrder(await saved.current()),
    async startHeld(said) {
      await recovered.notReady();
      const isLetGo = await decide(said, (item) => isStartOffered(item) || isGoOnOffered(item), letGo);
      if (isLetGo) startNext();
      return isLetGo;
    },
    async takeOut(said) {
      await recovered.notReady();
      return decide(
        said,
        ({ state }) => state === "held",
        () => null,
      );
    },
    markSeen: (said) => decide(said, (item) => item.state === "running" && needsUser(item), seen),
  };
}

async function allSaved(saved: SavedMap<QueuedIssue>, claims: Claims): Promise<void> {
  // What was asked for before is claimed or refused by then, and nothing is claimed after it.
  await saved.idle();
  await claims.settled();
  // What could not be saved before is tried once more.
  await saved.record(() => undefined).catch(() => undefined);
}

/** It is another's than that implementer's, in the same worktree. */
const worksIn = ({ state, run }: QueuedIssue, { session, worktree }: IssueSession): boolean =>
  state !== "done" && run !== null && run.session !== session && isSameRealPath(run.worktree, worktree);

interface TakenOut {
  said: string;
  /** What is out of the queue now. */
  gone?: QueuedIssue | undefined;
}

function takenOff(
  items: Map<string, QueuedIssue>,
  issue: { repo: string; issue: number },
  refusal: string | null,
  busy: Pick<ReadonlySet<string>, "has">[],
): TakenOut {
  if (refusal !== null) return { said: refusal };
  // Its item is what the next server finds the clean-up by.
  if (busy.some((keys) => keys.has(issueKey(issue)))) return { said: settlingText(issue) };
  const gone = items.get(issueKey(issue));
  items.delete(issueKey(issue));
  return { said: `${nameOf(issue)} is out of the queue.`, gone };
}

/** Its starter is told of interrupted work, unless it took that out itself. */
function tellDropped(deps: IssueQueueDeps, item: QueuedIssue | undefined, session: string): void {
  const entry = item && isToGoOn(item) && item.run?.parent !== session ? followed(item, "ended") : null;
  if (item && entry !== null) tellStarter(deps, item, entry, { kind: "dropped" });
}

export function createIssueQueue(deps: IssueQueueDeps): IssueQueueOnHost {
  const saved = createSavedMap<QueuedIssue>({ file: deps.file, restore: restoredQueue, unsaved: "[issue-queue] could not save what became of an issue" });
  let isStopping = false;
  const [settling, stoppedLooks] = [new Set<string>(), createStoppedLooks(deps.now)];
  const recovered = recovery(deps, saved, () => isStopping);
  const claims = createClaims(deps, saved, () => isStopping);
  const notReady = async (): Promise<string | null> => (isStopping ? STOPPING : recovered.notReady());
  let last = Promise.resolve();
  const onePass = async (): Promise<void> => {
    if ((await notReady()) !== null) return;
    await passOverQueue({ ...deps, saved, settling, isStopping: () => isStopping }, stoppedLooks);
  };
  const pass = (): Promise<void> => {
    last = last.then(onePass).catch((err: unknown) => console.error(`[issue-queue] ${messageOf(err)}`));
    return last;
  };
  return {
    pass,
    notReady,
    isRecovered: recovered.isRecovered,
    ...{ claim: claims.claim, claimGoOn: claims.claimGoOn, workOf: claims.workOf, ...notes(saved, () => isStopping) },
    idle: saved.idle,
    ...comingBack(saved, recovered.isRecovered),
    isWorktreeNeeded: async (entry) => [...(await saved.current()).values()].some((item) => worksIn(item, entry)),
    async stop() {
      isStopping = true;
      // At once as well: the server does not wait for as long as what is under way may take GitHub to answer.
      void saved.record(() => undefined).catch(() => undefined);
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
      const { said, gone } = await saved.change((items) => {
        const refusal = isStopping ? STOPPING : dropRefusal(issue, askerOf(items, session, { isUsers }), items.get(issueKey(issue)));
        return takenOff(items, issue, refusal, [deps.closing, settling]);
      });
      tellDropped(deps, gone, session);
      return said;
    },
  };
}

// What is saved around the start of an implementer (#4308), whoever starts it: that it is claimed, that its agent is about to
// run, and what came of it.
import { issueKey, type IssueRun, type QueuedIssue } from "../../common/issueQueue.js";
import type { IssueFacts, NO_SUCH_ISSUE } from "../git/issue-facts.js";
import type { SavedMap } from "../infra/fs/saved-map.js";
import type { IssueSession, StartRequest } from "../routes/issueSessions.js";
import { askerOf, assigned, claimed, directRefusal, isToGoOn, nameOf, originOf, settlingText, startFailed, started } from "./queue-rules.js";

/** What becomes of a start that was saved before it was made. */
export interface StartClaim {
  /** Right before the agent is started: from then on it may run though this server stops. Rejects when it cannot be saved. */
  starting: (run: IssueRun, title: string) => Promise<void>;
  /** Its first prompt was sent. */
  assigned: (session: string) => Promise<void>;
  started: (entry: IssueSession) => Promise<void>;
  failed: (why: string) => Promise<void>;
}

/** Who starts: a session, with startIssueSession, or the queue, while the issue is as it was `seen`. */
export interface StartedBy {
  parent: string | null;
  /** What that session was at work on when it asked: its work may end before the answer, and must not give it a helper's say. */
  work?: QueuedIssue | undefined;
  seen?: QueuedIssue;
}

/** What a start of an implementer, by the queue or by startIssueSession, goes through. */
export interface StartRecords {
  /** Why nothing can be started yet, or null once the implementers of the server before this one are followed. */
  notReady: () => Promise<string | null>;
  /** Saved first, so that a server that stops in the middle does not start it twice. Or why it is not to be started; rejects
   *  when it cannot be saved. */
  claim: (request: StartRequest, by: StartedBy) => Promise<StartClaim | string>;
  /** The same for one that is gone on with, while it is as it was `seen`. */
  claimGoOn: (seen: QueuedIssue, run: IssueRun) => Promise<StartClaim | string>;
  /** The issue whose implementer that session is by what was asked for before. Rejects when the issues cannot be read. */
  workOf: (session: string) => Promise<QueuedIssue | undefined>;
}

export interface ClaimDeps {
  /** The issues, by key, whose last implementer is being closed. */
  closing: ReadonlyMap<string, unknown>;
  /** The session's agent is started under the recorder, by which its pane is known. */
  noteRecorded: (session: string) => void;
  /** The user opened it, so what it asks for is their word. */
  isUsers: (session: string) => Promise<boolean>;
  /** Null when GitHub did not say. */
  factsOf: (repo: string, issue: number) => Promise<IssueFacts | null | typeof NO_SUCH_ISSUE>;
  now: () => number;
}

export const STOPPING = "MulmoTerminal is stopping.";

type Items = ReadonlyMap<string, QueuedIssue>;

function claimRefusal(deps: ClaimDeps, request: StartRequest, { seen }: StartedBy, known: QueuedIssue | undefined): string | null {
  if (seen !== undefined && known !== seen) return `${nameOf(request)} is not waiting in the queue any more.`;
  if (known !== undefined && isToGoOn(known)) return `The work on ${nameOf(request)} was interrupted, and the queue goes on with it once a place is free.`;
  // The branch and the worktree of the last one are the next one's too.
  return known?.state === "running" || deps.closing.has(issueKey(request)) ? settlingText(request) : null;
}

interface Standing {
  /** Why it may not start it. */
  refusal: string | null;
  /** The issue whose implementer it is. */
  from: string | null;
}

/** What the session is to that start, asked of the issues as they are then. */
async function standingOf(deps: ClaimDeps, request: StartRequest, { parent, work }: StartedBy): Promise<(items: Items) => Standing> {
  if (parent === null || (await deps.isUsers(parent))) return () => ({ refusal: null, from: null });
  const facts = await deps.factsOf(request.repo, request.issue);
  return (items) => {
    const asker = askerOf(items, parent, { work });
    return { refusal: directRefusal(request, asker, { facts, existing: items.get(issueKey(request)) }), from: originOf(asker) };
  };
}

export interface Claims extends Pick<StartRecords, "claim" | "claimGoOn" | "workOf"> {
  /** Once every start that was claimed is made or has failed. */
  settled: () => Promise<void>;
}

async function workIn(saved: SavedMap<QueuedIssue>, session: string): Promise<QueuedIssue | undefined> {
  const asker = askerOf(await saved.current(), session);
  return asker.kind === "implementer" ? asker.of : undefined;
}

/** What the session is at work on as its request comes in, which may end before the answer. Asked once more when the implementers
 *  of the server before this one are known. */
export async function askedDuring(
  { workOf, notReady }: Pick<StartRecords, "workOf" | "notReady">,
  session: string,
): Promise<{ refusal: string | null; work: QueuedIssue | undefined }> {
  const work = await workOf(session);
  const refusal = await notReady();
  return { refusal, work: work ?? (await workOf(session)) };
}

interface Claimed {
  item: QueuedIssue;
  known: QueuedIssue | undefined;
  isQueued: boolean;
}

function claimer(deps: ClaimDeps, saved: SavedMap<QueuedIssue>, underWay: Set<Promise<void>>): (key: string, made: Claimed) => StartClaim {
  const untilSettled = (): (() => void) => {
    let settle = (): void => undefined;
    const settled = new Promise<void>((resolve) => {
      settle = resolve;
    });
    underWay.add(settled);
    return () => {
      underWay.delete(settled);
      settle();
    };
  };
  return (key, { item, known, isQueued }) => {
    const settle = untilSettled();
    const put = (items: Map<string, QueuedIssue>, next: QueuedIssue): void => {
      items.set(key, next);
    };
    return {
      starting: (run, title) => {
        deps.noteRecorded(run.session);
        return saved.change((items) => put(items, { ...item, title: title || item.title, run }));
      },
      assigned: (session) =>
        saved.record((items) => {
          const now = items.get(key);
          if (now?.run?.session === session) put(items, assigned(now));
        }),
      // As it is by now: its first prompt may have been sent already.
      started: (entry) => saved.record((items) => put(items, started(items.get(key) ?? item, entry))).finally(settle),
      failed: (why) =>
        saved
          .record((items) => {
            if (known === undefined) items.delete(key);
            // Who starts it directly is told why it failed. The queue gives up after its own tries alone.
            else put(items, isQueued ? startFailed(known, why) : known);
          })
          .finally(settle),
    };
  };
}

export function createClaims(deps: ClaimDeps, saved: SavedMap<QueuedIssue>, isStopping: () => boolean): Claims {
  const underWay = new Set<Promise<void>>();
  const claimOf = claimer(deps, saved, underWay);
  return {
    settled: async () => {
      await Promise.all(underWay);
    },
    workOf: (session) => workIn(saved, session),
    async claimGoOn(seen, run) {
      const key = issueKey(seen);
      const item: QueuedIssue = { ...seen, state: "starting", detail: null, run };
      const refusal = await saved.change((items) => {
        if (isStopping()) return STOPPING;
        if (items.get(key) !== seen) return `${nameOf(seen)} is not waiting in the queue any more.`;
        if (deps.closing.has(key)) return settlingText(seen);
        items.set(key, item);
        return null;
      });
      if (refusal !== null) return refusal;
      deps.noteRecorded(run.session);
      return claimOf(key, { item, known: seen, isQueued: true });
    },
    async claim(request, by) {
      const key = issueKey(request);
      const standing = await standingOf(deps, request, by);
      const made = await saved.change((items) => {
        const known = items.get(key);
        const { refusal: refusedToThem, from } = standing(items);
        const refusal = isStopping() ? STOPPING : (claimRefusal(deps, request, by, known) ?? refusedToThem);
        if (refusal !== null) return refusal;
        const item = claimed(request, known, { nowMs: deps.now(), from, isByQueue: by.seen !== undefined });
        items.set(key, item);
        return { item, known };
      });
      return typeof made === "string" ? made : claimOf(key, { ...made, isQueued: by.seen !== undefined });
    },
  };
}

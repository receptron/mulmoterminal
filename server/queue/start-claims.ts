// What is saved around the start of an implementer (#4308), whoever starts it: that it is claimed, that its agent is about to
// run, and what came of it.
import { issueKey, type IssueRun, type QueuedIssue } from "../../common/issueQueue.js";
import type { IssueFacts } from "../git/issue-facts.js";
import type { SavedMap } from "../infra/fs/saved-map.js";
import type { IssueSession, StartRequest } from "../routes/issueSessions.js";
import { askerOf, assigned, claimed, directRefusal, nameOf, originOf, settlingText, startFailed, started } from "./queue-rules.js";

/** What becomes of a start that was saved before it was made. */
export interface StartClaim {
  /** Right before the agent is started: from then on it may run though this server stops. Rejects when it cannot be saved. */
  starting: (run: IssueRun) => Promise<void>;
  /** Its first prompt was sent. */
  assigned: (session: string) => Promise<void>;
  started: (entry: IssueSession, title: string | null) => Promise<void>;
  failed: (why: string) => Promise<void>;
}

/** Who starts: a session, with startIssueSession, or the queue, while the issue is as it was `seen`. */
export interface StartedBy {
  parent: string | null;
  seen?: QueuedIssue;
}

/** What a start of an implementer, by the queue or by startIssueSession, goes through. */
export interface StartRecords {
  /** Why nothing can be started yet, or null once the implementers of the server before this one are followed. */
  notReady: () => Promise<string | null>;
  /** Saved first, so that a server that stops in the middle does not start it twice. Or why it is not to be started; rejects
   *  when it cannot be saved. */
  claim: (request: StartRequest, by: StartedBy) => Promise<StartClaim | string>;
}

export interface ClaimDeps {
  /** The implementers the watch follows. */
  sessions: ReadonlyMap<string, IssueSession>;
  /** The issues, by key, whose last implementer is being closed. */
  closing: ReadonlySet<string>;
  /** The session's agent is started under the recorder, by which its pane is known. */
  noteRecorded: (session: string) => void;
  /** The user opened it, so what it asks for is their word. */
  isUsers: (session: string) => Promise<boolean>;
  /** Null when GitHub did not say. */
  factsOf: (repo: string, issue: number) => Promise<IssueFacts | null>;
  now: () => number;
}

export const STOPPING = "MulmoTerminal is stopping.";

type Items = ReadonlyMap<string, QueuedIssue>;

/** Its branch and worktree are the next one's too, so nothing is started before what became of the last one is settled. */
const isEnding = ({ sessions, closing }: ClaimDeps, key: string): boolean =>
  closing.has(key) || [...sessions.values()].some((entry) => entry.finished === null && issueKey(entry) === key);

function claimRefusal(deps: ClaimDeps, request: StartRequest, { seen }: StartedBy, known: QueuedIssue | undefined): string | null {
  if (seen !== undefined && known !== seen) return `${nameOf(request)} is not waiting in the queue any more.`;
  return isEnding(deps, issueKey(request)) ? settlingText(request) : null;
}

interface Standing {
  /** Why it may not start it. */
  refusal: string | null;
  /** The issue whose implementer it is. */
  from: string | null;
}

/** What the session is to that start, asked of the issues as they are then. */
async function standingOf(deps: ClaimDeps, request: StartRequest, parent: string | null): Promise<(items: Items) => Standing> {
  if (parent === null || (await deps.isUsers(parent))) return () => ({ refusal: null, from: null });
  const facts = await deps.factsOf(request.repo, request.issue);
  return (items) => {
    const asker = askerOf(items, parent, false);
    return { refusal: directRefusal(request, asker, { facts, existing: items.get(issueKey(request)) }), from: originOf(asker) };
  };
}

export interface Claims extends Pick<StartRecords, "claim"> {
  /** Once every start that was claimed is made or has failed. */
  settled: () => Promise<void>;
}

export function createClaims(deps: ClaimDeps, saved: SavedMap<QueuedIssue>, isStopping: () => boolean): Claims {
  const underWay = new Set<Promise<void>>();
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
  const claimOf = (key: string, item: QueuedIssue, known: QueuedIssue | undefined): StartClaim => {
    const settle = untilSettled();
    const put = (items: Map<string, QueuedIssue>, next: QueuedIssue): void => {
      items.set(key, next);
    };
    return {
      starting: (run) => {
        deps.noteRecorded(run.session);
        return saved.change((items) => put(items, { ...item, run }));
      },
      assigned: (session) =>
        saved.record((items) => {
          const now = items.get(key);
          if (now?.run?.session === session) put(items, assigned(now));
        }),
      // As it is by now: its first prompt may have been sent already.
      started: (entry, title) => saved.record((items) => put(items, started(items.get(key) ?? item, entry, title))).finally(settle),
      failed: (why) =>
        saved
          .record((items) => {
            if (known === undefined) items.delete(key);
            else put(items, known.state === "queued" ? startFailed(known, why) : known);
          })
          .finally(settle),
    };
  };
  return {
    settled: async () => {
      await Promise.all(underWay);
    },
    async claim(request, by) {
      const key = issueKey(request);
      const standing = await standingOf(deps, request, by.parent);
      const made = await saved.change((items) => {
        const known = items.get(key);
        const { refusal: refusedToThem, from } = standing(items);
        const refusal = isStopping() ? STOPPING : (claimRefusal(deps, request, by, known) ?? refusedToThem);
        if (refusal !== null) return refusal;
        const item = claimed(request, known, { nowMs: deps.now(), from });
        items.set(key, item);
        return { item, known };
      });
      return typeof made === "string" ? made : claimOf(key, made.item, made.known);
    },
  };
}

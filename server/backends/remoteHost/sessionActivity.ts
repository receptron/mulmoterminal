// Publishes a session's activity to Firestore so the phone can react to it (#439).
//
// The phone's terminal viewer can only poll today: the host writes exactly two things
// to Firestore — the presence doc and command docs — and neither carries per-session
// state. The presence doc is rebuilt inside @mulmoclaude/core and fully overwritten
// every heartbeat, so it cannot be extended from here. This adds a per-session doc
// instead, under the path the existing `users/{uid}/hosts/{document=**}` rule already
// covers, so no rules change and no core release are involved.
//
// Deliberately fire-and-forget: the caller sits on the synchronous hook path that
// serves Claude Code's own requests, and a Firestore hiccup must never disturb it.
import { deleteDoc, doc, serverTimestamp, setDoc, type DocumentReference, type Firestore } from "firebase/firestore";
import { backgroundOf } from "../../../common/activityBackground.js";
import type { WorkPhase } from "../../session/activity/workPhase.js";

export interface SessionActivity {
  working: boolean;
  waiting: boolean;
  // The two fields the phone needs to speak the same status vocabulary as the cockpit roster
  // (#727): `event` splits a `waiting` session into blocked (Notification) vs done (Stop), and
  // `workPhase` splits a `working` one into planning vs editing. Optional so a host that hasn't
  // observed them yet simply omits them and the reader degrades to working/waiting.
  event?: string | null;
  workPhase?: WorkPhase | null;
  // Background tasks the last turn left running, so the phone can say "working in background"
  // rather than idle (#3977). Absent when there are none, which is also what an older host writes.
  background?: number;
}

// What a caller may hand to `publish`. Deliberately looser than SessionActivity: a host that
// has not observed one of these writes the key holding `undefined`, and stripUndefined removes
// it before the write. The stored doc must not carry such a key — see the note in publish.
export interface SessionActivityInput extends Omit<SessionActivity, "event" | "workPhase" | "background"> {
  event?: string | null | undefined;
  workPhase?: WorkPhase | null | undefined;
  background?: number | undefined;
}

// `rev` is monotonic per session so a watcher can distinguish "changed again" from a
// re-delivered snapshot; `at` dates it for staleness checks.
export interface SessionActivityDoc extends SessionActivity {
  rev: number;
  at: unknown;
}

// Split from the publisher so tests can record writes without a Firestore.
export interface SessionActivityStore {
  write: (uid: string, hostId: string, sessionId: string, payload: SessionActivityDoc) => Promise<void>;
  remove: (uid: string, hostId: string, sessionId: string) => Promise<void>;
}

// Segments spelled out rather than spread: doc()'s overloads can't tell a string[]
// from a (reference, ...segments) call, and resolve to the wrong one.
const sessionDoc = (firestore: Firestore, uid: string, hostId: string, sessionId: string): DocumentReference =>
  doc(firestore, "users", uid, "hosts", hostId, "sessions", sessionId);

export const firestoreSessionActivityStore = (firestore: () => Firestore): SessionActivityStore => ({
  write: (uid, hostId, sessionId, payload) => setDoc(sessionDoc(firestore(), uid, hostId, sessionId), payload),
  remove: (uid, hostId, sessionId) => deleteDoc(sessionDoc(firestore(), uid, hostId, sessionId)),
});

// This write does NOT go through the command runner, so core's undefined guard never sees it —
// and here a rejected write is silent, since nothing awaits the result. `SessionActivity`'s
// optional fields are therefore spread only when present: Firestore refuses a document holding
// `undefined` at any depth, and one `event: undefined` from a caller would cost the phone the
// whole status update. Written out per field rather than filtered generically so the payload
// stays typed without a cast (see the spec pinning every field against `Required<>`).
const activityDoc = ({ working, waiting, event, workPhase, background }: SessionActivityInput, rev: number): SessionActivityDoc => ({
  working,
  waiting,
  ...(event !== undefined ? { event } : {}),
  ...(workPhase !== undefined ? { workPhase } : {}),
  ...(backgroundOf(background) > 0 ? { background: backgroundOf(background) } : {}),
  rev,
  at: serverTimestamp(),
});

export interface SessionActivityPublisherDeps {
  // Null while the remote host is disconnected. A non-null uid implies the session
  // handles exist, which is what makes the store's currentFirestore() safe to call —
  // that accessor THROWS when disconnected, unlike this one.
  uid: () => string | null;
  // Read per write: the channel is decided on connect and can differ per account.
  // Null until it is decided for the signed-in account; nothing is written then.
  hostId: () => string | null;
  store: SessionActivityStore;
  onError: (error: unknown) => void;
}

export function createSessionActivityPublisher(deps: SessionActivityPublisherDeps) {
  const revisions = new Map<string, number>();
  const published = new Map<string, string>();
  // Where each session was written, so teardown removes it there even after the channel changed.
  const writtenTo = new Map<string, Map<string, { uid: string; hostId: string }>>();
  const recordWrite = (sessionId: string, uid: string, hostId: string): void => {
    const locations = writtenTo.get(sessionId) ?? new Map<string, { uid: string; hostId: string }>();
    locations.set(`${uid}\0${hostId}`, { uid, hostId });
    writtenTo.set(sessionId, locations);
  };
  // Every field the phone renders belongs in the key: a turn that moves planning → implementing,
  // or a waiting one that changes from blocked to done, keeps the same working/waiting pair and
  // would otherwise be deduped away — leaving the phone showing the superseded status (#727).
  const stateKey = ({ working, waiting, event, workPhase, background }: SessionActivityInput): string =>
    `${working}:${waiting}:${event ?? ""}:${workPhase ?? ""}:${backgroundOf(background)}`;

  // Not every caller of the host's publishActivity is a state transition — generating
  // an AI title or clearing the header republishes an unchanged working/waiting pair.
  // Those must not bill a write, nor wake a watching phone into refetching a screen
  // that did not change.
  const publish = (sessionId: string, activity: SessionActivityInput): void => {
    const uid = deps.uid();
    const hostId = deps.hostId();
    if (!uid || !hostId) return;
    // The channel is part of the key: the same state is news to a channel that has not had it.
    const key = `${uid}\0${hostId}\0${stateKey(activity)}`;
    if (published.get(sessionId) === key) return;
    published.set(sessionId, key);
    const rev = (revisions.get(sessionId) ?? 0) + 1;
    revisions.set(sessionId, rev);
    const payload = activityDoc(activity, rev);
    recordWrite(sessionId, uid, hostId);
    deps.store.write(uid, hostId, sessionId, payload).catch((error: unknown) => {
      // The dedup entry is recorded optimistically, so a failed write would otherwise
      // swallow every later publish of the SAME state and leave the phone stale until
      // some different transition happened. Release it so the next one retries —
      // unless a newer state has already superseded this one, which is then the
      // truth worth keeping. `rev` deliberately still advances: a gap only tells a
      // watcher a write was lost, which is exactly what happened.
      if (published.get(sessionId) === key) published.delete(sessionId);
      deps.onError(error);
    });
  };

  // On teardown, so the phone's picker doesn't accumulate docs for dead sessions. The
  // local bookkeeping is dropped even when disconnected — a session that comes back
  // under the same id starts from a clean slate rather than inheriting a stale key.
  // Only this account's locations: another account's docs are not this session's to reach.
  const forget = (sessionId: string): void => {
    revisions.delete(sessionId);
    published.delete(sessionId);
    const recorded = [...(writtenTo.get(sessionId)?.values() ?? [])];
    writtenTo.delete(sessionId);
    const uid = deps.uid();
    if (!uid) return;
    const hostId = deps.hostId();
    const mine = recorded.filter((location) => location.uid === uid);
    const targets = mine.length > 0 || !hostId ? mine : [{ uid, hostId }];
    targets.forEach((location) => {
      deps.store.remove(location.uid, location.hostId, sessionId).catch(deps.onError);
    });
  };

  return { publish, forget };
}

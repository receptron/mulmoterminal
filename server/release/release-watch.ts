// Prepares the next release of the repositories that ask for it (#4365): looks now and then whether it is time, and starts
// the session that does it. That session asks the user before anything is merged or tagged.
import type { ReleaseSettings } from "../../common/releaseSettings.js";
import { messageOf } from "../errors.js";
import { createSavedMap, type SavedFile, type SavedMap } from "../infra/fs/saved-map.js";
import {
  begunRun,
  nextTry,
  releaseOverAtMs,
  releaseStep,
  restoredRuns,
  runKey,
  type ReleaseFacts,
  type ReleaseRun,
  type ReleaseState,
} from "./release-rules.js";

export interface DeclaredRelease {
  repo: string;
  /** Its clone on this machine. */
  dir: string;
  settings: ReleaseSettings;
}

export interface ReleaseWatchDeps {
  file: SavedFile<ReleaseRun>;
  declared: () => Promise<DeclaredRelease[]>;
  /** Null when GitHub could not say. */
  factsOf: (repo: string) => Promise<ReleaseFacts | null>;
  /** False while it cannot be told which sessions run. */
  lookAtSessions: () => Promise<boolean>;
  isRunning: (session: string) => boolean;
  /** Its agent has taken a prompt since this server started. */
  hasTakenPrompt: (session: string) => boolean;
  hasOpenQuestion: (session: string) => Promise<boolean>;
  isClosed: (session: string) => boolean;
  isQueueBusy: (repo: string) => Promise<boolean>;
  newSessionId: () => string;
  /** Ends a session for good, with its cell and its question. Null when it was left, for somebody may be at work there; false when it is not certain. */
  close: (session: string) => Promise<boolean | null>;
  /** `onAssigned` once its agent has said that it took the task. */
  spawn: (session: string, turn: string, onAssigned: () => void) => Promise<void>;
  now: () => number;
}

export interface ReleaseWatch {
  pass: () => Promise<void>;
  /** A session that works on a release that is not over. */
  isAtRelease: (session: string) => boolean;
  /** It belongs to a release that may be about to go on in another session: a page that shows it waits. */
  mayComeBack: (session: string) => Promise<boolean>;
  /** Somebody ended the session for good: the user says "not yet". */
  noteEnded: (session: string) => void;
  /** Resolves once nothing is being saved, and starts nothing more. */
  stop: () => Promise<void>;
}

/** After this a session is not typed its task any more. Less than the time between two looks. */
export const TASK_GIVEN_WITHIN_MS = 10 * 60_000;

export const RELEASE_SKILL = "mulmoterminal-release-prep";

/** Names the skill in words, for it is pasted, and a pasted `/command` need not be taken for one. */
export function releaseTurn({ repo, dir }: DeclaredRelease, facts: ReleaseFacts, goesOn: boolean): string {
  const last = facts.tag ? `The last version tag is ${facts.tag.name}.` : "No version tag was found.";
  const interrupted = goesOn ? " An earlier session on this release was interrupted: find out how far it got, and go on from there." : "";
  return `Use the ${RELEASE_SKILL} skill to prepare the next release of ${repo}. Its clone on this machine: ${dir}. ${last}${interrupted}`;
}

const noteUnsaved = (err: unknown): void => console.error(`[release] could not note what became of a session: ${messageOf(err)}`);

type SavedRun = Pick<ReleaseRun, "session" | "overAtMs">;

/** The sessions of releases that are not over, or still wait for an answer. */
function sessionsOf(savedRuns: readonly SavedRun[]) {
  const kept = new Set(savedRuns.map(({ session }) => session));
  /** Of the server before this one, and not looked at yet. */
  const unsettled = new Set(savedRuns.flatMap(({ session, overAtMs }) => (overAtMs === null ? [session] : [])));
  const letGo = (session: string): void => {
    kept.delete(session);
    unsettled.delete(session);
  };
  return { kept, unsettled, letGo };
}

function sessionStarter(deps: ReleaseWatchDeps, saved: SavedMap<ReleaseRun>, sessions: ReturnType<typeof sessionsOf>, isStopping: () => boolean) {
  const change = (key: string, session: string, next: (run: ReleaseRun) => ReleaseRun): Promise<void> =>
    saved.record((runs) => {
      const run = runs.get(key);
      if (run?.session === session) runs.set(key, next(run));
    });

  // Written down before it is started: a server that stops in between starts no second one beside it.
  const spawn = async (release: DeclaredRelease, facts: ReleaseFacts, run: ReleaseRun): Promise<void> => {
    const key = runKey(release.repo);
    await saved.change((runs) => runs.set(key, run));
    sessions.kept.add(run.session);
    const goesOn = run.tries > 1;
    await deps.spawn(
      run.session,
      releaseTurn(release, facts, goesOn),
      () => void change(key, run.session, (now) => ({ ...now, isAssigned: true })).catch(noteUnsaved),
    );
    console.log(`[release] ${goesOn ? "goes on with" : "prepares"} the next release of ${release.repo} in session ${run.session}`);
  };

  // Two sessions on the one branch would each ask the user, and one could undo what the other does.
  const end = async (run: ReleaseRun): Promise<void> => {
    const isEnded = await deps.close(run.session);
    if (isEnded) return sessions.letGo(run.session);
    // One that was left is as before: it may go on, and the user may close it.
    if (isEnded === null) await change(runKey(run.repo), run.session, (now) => ({ ...now, isReplacing: false }));
    throw new Error(`its session ${run.session} ${isEnded === null ? "was left open, for somebody may be at work there" : "could not be ended"}`);
  };

  const begin = async (release: DeclaredRelease, state: ReleaseState): Promise<void> => {
    if (state.run) await end(state.run);
    if (!isStopping()) await spawn(release, state.facts, begunRun(release.repo, deps.newSessionId(), state));
  };

  const goOn = async (release: DeclaredRelease, facts: ReleaseFacts, run: ReleaseRun): Promise<void> => {
    const isStillOn = await saved.change((runs) => {
      const now = runs.get(runKey(release.repo));
      // Its cell may have been closed since it was looked at.
      if (now?.session !== run.session || now.overAtMs !== null) return false;
      runs.set(runKey(release.repo), { ...now, isReplacing: true });
      return true;
    });
    if (!isStillOn) return;
    await end(run);
    if (!isStopping()) await spawn(release, facts, nextTry(run, deps.newSessionId(), deps.now()));
  };

  const isAtWork = (run: ReleaseRun): boolean => {
    // One that never took its task waits at an empty prompt, or at a login, for good.
    const isBeingGiven = deps.now() - run.triedAtMs < TASK_GIVEN_WITHIN_MS;
    return !run.isReplacing && deps.isRunning(run.session) && (run.isAssigned || deps.hasTakenPrompt(run.session) || isBeingGiven);
  };

  return { change, begin, goOn, isAtWork };
}

export function createReleaseWatch(deps: ReleaseWatchDeps, savedRuns: readonly SavedRun[]): ReleaseWatch {
  const saved = createSavedMap<ReleaseRun>({ file: deps.file, restore: restoredRuns, unsaved: "[release] could not save which releases are being prepared" });
  let isStopping = false;
  const sessions = sessionsOf(savedRuns);
  const { change, begin, goOn, isAtWork } = sessionStarter(deps, saved, sessions, () => isStopping);

  const look = async (release: DeclaredRelease): Promise<void> => {
    const facts = await deps.factsOf(release.repo);
    if (facts === null) return;
    const isQueueBusy = await deps.isQueueBusy(release.repo);
    const run = (await saved.current()).get(runKey(release.repo)) ?? null;
    const about = { isRunning: run !== null && isAtWork(run), isClosed: run !== null && deps.isClosed(run.session) };
    const state: ReleaseState = { facts, settings: release.settings, run, ...about, isQueueBusy, nowMs: deps.now() };
    const step = isStopping ? "wait" : releaseStep(state);
    const overAtMs = run && releaseOverAtMs(run, state);
    if (run && overAtMs !== null) {
      await change(runKey(release.repo), run.session, (now) => ({ ...now, overAtMs }));
      // The user may still have to say that it is published.
      if (!(await deps.hasOpenQuestion(run.session))) sessions.letGo(run.session);
    } else if (run) {
      // Also after a look that found the key missing, as on another branch of the clone.
      sessions.kept.add(run.session);
    }
    if (step === "goOn" && run) await goOn(release, facts, run);
    if (step === "start") await begin(release, state);
  };

  /** Nobody asks for their releases any more. */
  const letGoUndeclared = async (releases: readonly DeclaredRelease[]): Promise<void> => {
    const declared = new Set(releases.map(({ repo }) => runKey(repo)));
    [...(await saved.current())].filter(([key]) => !declared.has(key)).forEach(([, { session }]) => sessions.letGo(session));
  };

  const lookAtAll = async (): Promise<void> => {
    const releases = await deps.declared();
    await letGoUndeclared(releases);
    if (releases.length === 0 || !(await deps.lookAtSessions())) return;
    for (const release of releases)
      await look(release).catch((err: unknown) => console.error(`[release] could not see to the next release of ${release.repo}: ${messageOf(err)}`));
  };

  return {
    async pass() {
      await lookAtAll().catch((err: unknown) => console.error(`[release] could not look for releases to prepare: ${messageOf(err)}`));
      // Also when nothing could be told: a page does not wait for the next look.
      sessions.unsettled.clear();
    },
    isAtRelease: (session) => sessions.kept.has(session),
    mayComeBack: async (session) => sessions.unsettled.has(session),
    noteEnded: (session) => {
      const noted = saved.record((runs) => {
        const [key, run] = [...runs].find(([, one]) => one.session === session && one.overAtMs === null && !one.isReplacing) ?? [];
        if (key !== undefined && run) runs.set(key, { ...run, overAtMs: deps.now() });
      });
      noted.catch(noteUnsaved);
    },
    stop: () => {
      isStopping = true;
      return saved.idle();
    },
  };
}

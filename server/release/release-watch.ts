// Prepares the next release of the repositories that ask for it (#4365): looks now and then whether it is time, and starts
// the session that does it. That session asks the user before anything is merged or tagged.
import type { ReleaseSettings } from "../../common/releaseSettings.js";
import { messageOf } from "../errors.js";
import { createSavedMap, type SavedFile } from "../infra/fs/saved-map.js";
import { releaseStep, restoredRuns, runKey, isReleaseOver, type ReleaseFacts, type ReleaseRun } from "./release-rules.js";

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
  isClosed: (session: string) => boolean;
  isQueueBusy: (repo: string) => Promise<boolean>;
  newSessionId: () => string;
  /** `onAssigned` once its agent has said that it took the task. */
  spawn: (session: string, turn: string, onAssigned: () => void) => Promise<void>;
  now: () => number;
}

export interface ReleaseWatch {
  pass: () => Promise<void>;
  /** A session that works on a release that is not over. */
  isAtRelease: (session: string) => boolean;
  /** Resolves once nothing is being saved, and starts nothing more. */
  stop: () => Promise<void>;
}

/** After this a session is not given its task any more. Less than the time between two looks. */
export const TASK_GIVEN_WITHIN_MS = 10 * 60_000;

export const RELEASE_SKILL = "mulmoterminal-release-prep";

/** Names the skill in words, for it is pasted, and a pasted `/command` need not be taken for one. */
export function releaseTurn({ repo, dir }: DeclaredRelease, facts: ReleaseFacts, goesOn: boolean): string {
  const last = facts.tag ? `The last version tag is ${facts.tag.name}.` : "It has no version tag yet.";
  const interrupted = goesOn ? " An earlier session on this release was interrupted: find out how far it got, and go on from there." : "";
  return `Use the ${RELEASE_SKILL} skill to prepare the next release of ${repo}. Its clone on this machine: ${dir}. ${last}${interrupted}`;
}

export function createReleaseWatch(deps: ReleaseWatchDeps, savedSessions: readonly string[]): ReleaseWatch {
  const saved = createSavedMap<ReleaseRun>({ file: deps.file, restore: restoredRuns, unsaved: "[release] could not save which releases are being prepared" });
  const kept = new Set(savedSessions);
  const startedHereAtMs = new Map<string, number>();
  let isStopping = false;

  const noteAssigned = (key: string, session: string): Promise<void> =>
    saved.record((runs) => {
      const run = runs.get(key);
      if (run?.session === session) runs.set(key, { ...run, isAssigned: true });
    });

  // Written down before it is started: a server that stops in between starts no second one beside it.
  const start = async (release: DeclaredRelease, facts: ReleaseFacts, before: ReleaseRun | null): Promise<void> => {
    const session = deps.newSessionId();
    const key = runKey(release.repo);
    const run = { repo: release.repo, session, startedAtMs: before?.startedAtMs ?? deps.now(), tries: (before?.tries ?? 0) + 1, isAssigned: false };
    await saved.change((runs) => runs.set(key, run));
    kept.add(session);
    startedHereAtMs.set(session, deps.now());
    await deps.spawn(session, releaseTurn(release, facts, before !== null), () => void noteAssigned(key, session));
    console.log(`[release] ${before ? "goes on with" : "prepares"} the next release of ${release.repo} in session ${session}`);
  };

  const look = async (release: DeclaredRelease): Promise<void> => {
    const facts = await deps.factsOf(release.repo);
    const run = (await saved.current()).get(runKey(release.repo)) ?? null;
    if (facts === null) return;
    const isClosed = run !== null && deps.isClosed(run.session);
    // One that never took its task waits at an empty prompt, or at a login, for good.
    const isBeingGiven = run !== null && deps.now() - (startedHereAtMs.get(run.session) ?? -Infinity) < TASK_GIVEN_WITHIN_MS;
    const isRunning = run !== null && deps.isRunning(run.session) && (run.isAssigned || isBeingGiven);
    const step = releaseStep({
      facts,
      settings: release.settings,
      run,
      isRunning,
      isClosed,
      isQueueBusy: await deps.isQueueBusy(release.repo),
      nowMs: deps.now(),
    });
    if (run !== null && isReleaseOver(run, facts, isClosed)) kept.delete(run.session);
    if (step !== "wait" && !isStopping) await start(release, facts, step === "goOn" ? run : null);
  };

  return {
    async pass() {
      try {
        const releases = await deps.declared();
        if (releases.length === 0 || !(await deps.lookAtSessions())) return;
        for (const release of releases)
          await look(release).catch((err: unknown) => console.error(`[release] could not see to the next release of ${release.repo}: ${messageOf(err)}`));
      } catch (err) {
        console.error(`[release] could not look for releases to prepare: ${messageOf(err)}`);
      }
    },
    isAtRelease: (session) => kept.has(session),
    stop: () => {
      isStopping = true;
      return saved.idle();
    },
  };
}

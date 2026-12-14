// Skills whose SKILL.md asks for a `schedule:` run on it (#4015). The scheduling itself is
// `@mulmoclaude/core/scheduler`'s, shared with MulmoClaude so both read the frontmatter the same
// way and claim each window once; this file reads MulmoTerminal's skills and starts the chat.
import { createSkillScheduler, planSkillTasks, type ScheduledSkillTask, type SkillScheduler } from "@mulmoclaude/core/scheduler";
import type { ITaskManager, SchedulerLogger, TaskTrigger } from "@mulmoclaude/core/scheduler";
import { projectSkillsDir, userSkillsDir } from "../collections/collections.js";
import { canonicalPath } from "../../infra/fs/canonical-path.js";
import { existingWorkspace } from "../../config/workspace.js";
import { fireScheduledChat, type ScheduledChatSpawn } from "./scheduled-run.js";
import { isScheduledChatAgent, planSkillRun } from "./skill-run-message.js";
import { scanHiddenSkills, scanSkillsDir } from "./skill-scan.js";
import {
  assembleSkillSources,
  mergeWorkspaceScope,
  projectRootsToScan,
  settleScopes,
  withoutHidden,
  sourcesSignature,
  type FoundSkill,
  type HostSkillSource,
  type ProjectRoot,
  type ScopeRead,
  type ScopeSkills,
} from "./skill-schedule-sources.js";

/** How often the skills on disk are compared with the registrations. A poll for the reason
 *  collectionWatchers.ts gives: nothing emits when a project is saved, and a skill can be edited by
 *  any program. A pass over unchanged skills registers nothing. */
const SKILL_SYNC_INTERVAL_MS = 60_000;

export interface SkillSchedulesDeps {
  taskManager: ITaskManager;
  spawnChat: ScheduledChatSpawn;
  workspace: string;
  /** Where the window claims live: the workspace's state root. */
  claimRoot: string;
  projectRoots: () => string[];
  /** Resolves true while the saved scheduler state is loaded. Asked on every pass with a skill to
   *  schedule: a run records into the state file, and a failed load (or an init that failed before
   *  it) leaves no footing for that. False unregisters every skill until a later pass gets true. */
  stateReady: () => Promise<boolean>;
  /** Told when at least one skill task is registered, so the tick loop runs. */
  onRegistered: () => void;
  log: SchedulerLogger;
  /** Override `~/.claude/skills`, for tests. */
  userDir?: string;
  /** Settles before the first pass: a previous instance's teardown, so its removals cannot land
   *  after this one's registrations. */
  after?: Promise<void>;
}

export interface SkillSchedules {
  list: () => ScheduledSkillTask[];
  /** Re-read the skills, and refresh the registrations when they changed. Serialised. */
  sync: () => Promise<void>;
  /** Resolves once this instance's tasks are unregistered. */
  stop: () => Promise<void>;
}

export function startSkillSchedules(deps: SkillSchedulesDeps): SkillSchedules {
  const registry = createSkillRegistry(deps);
  const previousStopped = (deps.after ?? Promise.resolve()).catch(() => undefined);
  const sync = serialised(registry.syncOnce, deps.log, previousStopped);
  void sync();
  const timer = setInterval(() => void sync(), SKILL_SYNC_INTERVAL_MS);
  timer.unref();
  // Settles only after the previous instance's teardown too, so a chain of replacements unregisters in order.
  const stop = async (): Promise<void> => {
    clearInterval(timer);
    registry.halt();
    await previousStopped;
    await registry.scheduler.clear();
  };
  return { list: () => registry.scheduler.list(), sync, stop };
}

// The skills as last read, and the scheduler that registers them. A read that finds what the
// previous one found asks for no refresh.
function createSkillRegistry(deps: SkillSchedulesDeps): { scheduler: SkillScheduler<string>; syncOnce: () => Promise<void>; halt: () => void } {
  // What the next refresh plans from, and what the registered tasks WERE planned from. Two, because
  // core waits for in-flight claims before it swaps registrations: a task dispatched in that wait must
  // run the file it was planned from, not one a newer scan put under the same id.
  let current: HostSkillSource[] = [];
  let registeredSources: HostSkillSource[] = [];
  let signature: string | null = null;
  let stopped = false;
  let lastGood = new Map<string, ScopeSkills>();
  const scheduler = createSkillScheduler({
    taskManager: deps.taskManager,
    listSources: async () => current,
    // A finished turn is how a run's outcome is recorded, so only agents whose turn end reaches the
    // recorder run here (skill-run-message.ts). A skill naming another agent is logged and left unclaimed.
    canRunAgent: isScheduledChatAgent,
    dispatch: (task, trigger) => fireSkillTask(deps.spawnChat, task, trigger, skillFileOf(registeredSources, task.id)),
    log: deps.log,
  });
  // The signature is kept only once a refresh has succeeded, so a failed pass is retried by the next.
  const syncOnce = async (): Promise<void> => {
    const scopes = await readScopes(deps, lastGood);
    lastGood = new Map(scopes.all.map((scope) => [scope.key, scope]));
    const next = assembleSkillSources(scopes.workspace, scopes.projects, deps.claimRoot);
    const nextSignature = sourcesSignature(next);
    if (stopped) return;
    // Asked on every pass with something to schedule, changed or not: a load that failed since the
    // last one leaves the registrations on a state that did not load, and this pass is the retry.
    if (planSkillTasks(next, isScheduledChatAgent).tasks.length > 0 && !(await deps.stateReady())) {
      if (!stopped) await unregisterAll();
      return;
    }
    if (stopped || nextSignature === signature) return;
    current = next;
    const registered = await scheduler.refresh();
    // Core's swap is synchronous after its last await and a tick is a timer, so no dispatch runs
    // between the new registrations and this line.
    registeredSources = next;
    signature = nextSignature;
    if (registered > 0 && !stopped) deps.onRegistered();
  };
  const unregisterAll = async (): Promise<void> => {
    current = [];
    signature = null;
    await scheduler.clear();
    registeredSources = [];
  };
  const halt = (): void => {
    stopped = true;
  };
  return { scheduler, syncOnce, halt };
}

// Passes run one after another: a pass started while one is reading must still run, as it may be
// the one that sees the change.
function serialised(work: () => Promise<void>, log: SchedulerLogger, after: Promise<void>): () => Promise<void> {
  let queue: Promise<void> = after;
  return () => {
    queue = queue.then(work).catch((err: unknown) => log.warn("skill schedules not read", { error: String(err) }));
    return queue;
  };
}

// The file the registered source of `taskId` was read from.
const skillFileOf = (sources: readonly HostSkillSource[], taskId: string): string | undefined => sources.find((source) => source.taskId === taskId)?.skillFile;

function fireSkillTask(spawnChat: ScheduledChatSpawn, task: ScheduledSkillTask, trigger: TaskTrigger, skillFile: string | undefined): Promise<string> {
  const planned = planSkillRun(task, skillFile);
  return fireScheduledChat({
    id: task.id,
    name: task.name,
    schedule: task.schedule,
    message: planned.ok ? planned.message : "",
    trigger,
    // A run that cannot be started fails here, inside the recorder, so it is filed as this window's run.
    spawnChat: (message, onComplete) => {
      if (!planned.ok) throw new Error(planned.error);
      return spawnChat(message, onComplete, { cwd: task.cwd, agent: planned.agent });
    },
  });
}

interface Scopes {
  workspace: ScopeSkills;
  projects: ScopeSkills[];
  all: ScopeSkills[];
}

// Each scope read on its own, so a failure costs only that scope (settleScopes). The project list
// itself failing throws, which keeps every registration as it is.
async function readScopes(deps: SkillSchedulesDeps, lastGood: ReadonlyMap<string, ScopeSkills>): Promise<Scopes> {
  const userDir = deps.userDir ?? userSkillsDir();
  const roots = projectRootsToScan(deps.workspace, deps.projectRoots(), resolveProjectRoot, canonicalPath, projectSkillsDir, userDir);
  const workspaceRoot: ProjectRoot = { cwd: deps.workspace, key: canonicalPath(deps.workspace) };
  const workspaceRead = await attempt(workspaceRoot, () => readWorkspaceSkills(deps.workspace, userDir), deps.log);
  const projectReads = await roots.reduce<Promise<ScopeRead[]>>(
    async (previous, root) => [...(await previous), await attempt(root, () => readProjectSkills(root.cwd, userDir), deps.log)],
    Promise.resolve([]),
  );
  const workspace = settleScopes([workspaceRead], lastGood)[0] ?? { root: workspaceRoot.cwd, key: workspaceRoot.key, skills: [] };
  const projects = settleScopes(projectReads, lastGood);
  return { workspace, projects, all: [workspace, ...projects] };
}

async function attempt(root: ProjectRoot, read: () => Promise<FoundSkill[]>, log: SchedulerLogger): Promise<ScopeRead> {
  try {
    return { root: root.cwd, key: root.key, skills: await read() };
  } catch (error) {
    log.warn("skill schedules: a scope could not be read, keeping what it last had", { root: root.cwd, error: String(error) });
    return { root: root.cwd, key: root.key, error };
  }
}

async function readWorkspaceSkills(workspace: string, userDir: string): Promise<FoundSkill[]> {
  const [userSkills, workspaceSkills, hidden] = await Promise.all([
    scanSkillsDir(userDir),
    scanSkillsDir(projectSkillsDir(workspace)),
    scanHiddenSkills(workspace, userDir),
  ]);
  return withoutHidden(mergeWorkspaceScope(userSkills, workspaceSkills), hidden);
}

async function readProjectSkills(root: string, userDir: string): Promise<FoundSkill[]> {
  const [found, hidden] = await Promise.all([scanSkillsDir(projectSkillsDir(root)), scanHiddenSkills(root, userDir)]);
  return withoutHidden(found, hidden);
}

// The launcher's own rule for a directory it may start in, so a saved relative or deleted path is
// never scanned or run.
function resolveProjectRoot(raw: string): ProjectRoot | null {
  const accepted = existingWorkspace(raw);
  if (accepted === null) return null;
  const real = canonicalPath(accepted);
  return { cwd: real, key: real };
}

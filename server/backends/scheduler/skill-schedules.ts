// Skills whose SKILL.md asks for a `schedule:` run on it (#4015). The scheduling itself is
// `@mulmoclaude/core/scheduler`'s, shared with MulmoClaude so both read the frontmatter the same
// way and claim each window once; this file reads MulmoTerminal's skills and starts the chat.
import {
  createSkillScheduler,
  planSkillTasks,
  type ScheduledSkillTask,
  type SkillAgent,
  type SkillScheduleSource,
  type SkillScheduler,
} from "@mulmoclaude/core/scheduler";
import type { ITaskManager, SchedulerLogger, TaskTrigger } from "@mulmoclaude/core/scheduler";
import { projectSkillsDir, userSkillsDir } from "../collections/collections.js";
import { canonicalPath } from "../../infra/fs/canonical-path.js";
import { existingWorkspace } from "../../config/workspace.js";
import { fireScheduledChat, type ScheduledChatSpawn } from "./scheduled-run.js";
import { scanHiddenSkills, scanSkillsDir } from "./skill-scan.js";
import {
  assembleSkillSources,
  mergeWorkspaceScope,
  projectRootsToScan,
  withoutHidden,
  sourcesSignature,
  type ProjectRoot,
  type ScopeSkills,
} from "./skill-schedule-sources.js";

/** How often the skills on disk are compared with the registrations. A poll for the reason
 *  collectionWatchers.ts gives: nothing emits when a project is saved, and a skill can be edited by
 *  any program. A pass over unchanged skills registers nothing. */
const SKILL_SYNC_INTERVAL_MS = 60_000;

// Claude only for now: a finished turn is how a run's outcome is recorded, and only claude's is
// certain to arrive (see the hidden-worker note in plugin-routes.ts). A skill naming another agent is
// logged and left unclaimed.
const canRunAgent = (agent: SkillAgent): boolean => agent === "claude";

export interface SkillSchedulesDeps {
  taskManager: ITaskManager;
  spawnChat: ScheduledChatSpawn;
  workspace: string;
  /** Where the window claims live: the workspace's state root. */
  claimRoot: string;
  projectRoots: () => string[];
  /** Resolves true once the saved scheduler state is loaded. Asked before any skill task is
   *  registered: a run saves the whole state map, so one finishing before the load would save over
   *  every task's history. False leaves the registrations as they are until a later pass. */
  stateReady: () => Promise<boolean>;
  /** Told when at least one skill task is registered, so the tick loop runs. */
  onRegistered: () => void;
  log: SchedulerLogger;
  /** Override `~/.claude/skills`, for tests. */
  userDir?: string;
}

export interface SkillSchedules {
  list: () => ScheduledSkillTask[];
  /** Re-read the skills, and refresh the registrations when they changed. Serialised. */
  sync: () => Promise<void>;
  stop: () => void;
}

export function startSkillSchedules(deps: SkillSchedulesDeps): SkillSchedules {
  const registry = createSkillRegistry(deps);
  const sync = serialised(registry.syncOnce, deps.log);
  void sync();
  const timer = setInterval(() => void sync(), SKILL_SYNC_INTERVAL_MS);
  timer.unref();
  const stop = (): void => {
    clearInterval(timer);
    registry.stop();
  };
  return { list: () => registry.scheduler.list(), sync, stop };
}

// The skills as last read, and the scheduler that registers them. A read that finds what the
// previous one found asks for no refresh.
function createSkillRegistry(deps: SkillSchedulesDeps): { scheduler: SkillScheduler<string>; syncOnce: () => Promise<void>; stop: () => void } {
  let current: SkillScheduleSource[] = [];
  let signature: string | null = null;
  let stopped = false;
  const scheduler = createSkillScheduler({
    taskManager: deps.taskManager,
    listSources: async () => current,
    canRunAgent,
    dispatch: (task, trigger) => fireSkillTask(deps.spawnChat, task, trigger),
    log: deps.log,
  });
  // The signature is kept only once a refresh has succeeded, so a failed pass is retried by the next.
  const syncOnce = async (): Promise<void> => {
    const next = await readSkillSources(deps);
    const nextSignature = sourcesSignature(next);
    if (nextSignature === signature) return;
    if (planSkillTasks(next, canRunAgent).tasks.length > 0 && !(await deps.stateReady())) return;
    if (stopped) return;
    current = next;
    const registered = await scheduler.refresh();
    signature = nextSignature;
    if (registered > 0 && !stopped) deps.onRegistered();
  };
  const stop = (): void => {
    stopped = true;
    void scheduler.clear();
  };
  return { scheduler, syncOnce, stop };
}

// Passes run one after another: a pass started while one is reading must still run, as it may be
// the one that sees the change.
function serialised(work: () => Promise<void>, log: SchedulerLogger): () => Promise<void> {
  let queue: Promise<void> = Promise.resolve();
  return () => {
    queue = queue.then(work).catch((err: unknown) => log.warn("skill schedules not read", { error: String(err) }));
    return queue;
  };
}

function fireSkillTask(spawnChat: ScheduledChatSpawn, task: ScheduledSkillTask, trigger: TaskTrigger): Promise<string> {
  return fireScheduledChat({
    id: task.id,
    name: task.name,
    schedule: task.schedule,
    message: `/${task.name}`,
    trigger,
    spawnChat: (message, onComplete) => spawnChat(message, onComplete, { cwd: task.cwd }),
  });
}

async function readSkillSources(deps: SkillSchedulesDeps): Promise<SkillScheduleSource[]> {
  const userDir = deps.userDir ?? userSkillsDir();
  const roots = projectRootsToScan(deps.workspace, deps.projectRoots(), resolveProjectRoot, canonicalPath, projectSkillsDir, userDir);
  const [userSkills, workspaceSkills] = await Promise.all([scanSkillsDir(userDir), scanSkillsDir(projectSkillsDir(deps.workspace))]);
  const workspaceHidden = await scanHiddenSkills(deps.workspace, userDir);
  const workspace: ScopeSkills = {
    root: deps.workspace,
    key: canonicalPath(deps.workspace),
    skills: withoutHidden(mergeWorkspaceScope(userSkills, workspaceSkills), workspaceHidden),
  };
  const projects = await roots.reduce<Promise<ScopeSkills[]>>(
    async (previous, root) => [...(await previous), await readProjectScope(root, userDir)],
    Promise.resolve([]),
  );
  return assembleSkillSources(workspace, projects, deps.claimRoot);
}

async function readProjectScope(root: ProjectRoot, userDir: string): Promise<ScopeSkills> {
  const [found, hidden] = await Promise.all([scanSkillsDir(projectSkillsDir(root.cwd)), scanHiddenSkills(root.cwd, userDir)]);
  return { root: root.cwd, key: root.key, skills: withoutHidden(found, hidden) };
}

// The launcher's own rule for a directory it may start in, so a saved relative or deleted path is
// never scanned or run.
function resolveProjectRoot(raw: string): ProjectRoot | null {
  const cwd = existingWorkspace(raw);
  return cwd === null ? null : { cwd, key: canonicalPath(cwd) };
}

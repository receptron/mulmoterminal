// Skills whose SKILL.md asks for a `schedule:` run on it (#4015). The scheduling itself is
// `@mulmoclaude/core/scheduler`'s, shared with MulmoClaude so both read the frontmatter the same
// way and claim each window once; this file reads MulmoTerminal's skills and starts the chat.
import { createSkillScheduler, type ScheduledSkillTask, type SkillAgent, type SkillScheduleSource, type SkillScheduler } from "@mulmoclaude/core/scheduler";
import type { ITaskManager, SchedulerLogger, TaskTrigger } from "@mulmoclaude/core/scheduler";
import { collectSkills, discoverSkills } from "../remoteHost/skills.js";
import { hiddenSkills } from "../remoteHost/skillOverrides.js";
import { readSkillDocOrThrow } from "../skills/skillCatalog.js";
import { projectSkillsDir, userSkillsDir } from "../collections/collections.js";
import { isSameRealPath } from "../../infra/fs/canonical-path.js";
import { fireScheduledChat, type ScheduledChatSpawn } from "./scheduled-run.js";
import { assembleSkillSources, projectRootsToScan, sourcesSignature, type FoundSkill, type ScopeSkills } from "./skill-schedule-sources.js";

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
  return { list: () => registry.scheduler.list(), sync, stop: () => clearInterval(timer) };
}

// The skills as last read, and the scheduler that registers them. A read that finds what the
// previous one found asks for no refresh.
function createSkillRegistry(deps: SkillSchedulesDeps): { scheduler: SkillScheduler<string>; syncOnce: () => Promise<void> } {
  let current: SkillScheduleSource[] = [];
  let signature: string | null = null;
  const scheduler = createSkillScheduler({
    taskManager: deps.taskManager,
    listSources: async () => current,
    canRunAgent,
    dispatch: (task, trigger) => fireSkillTask(deps.spawnChat, task, trigger),
    log: deps.log,
  });
  const syncOnce = async (): Promise<void> => {
    const next = await readSkillSources(deps);
    const nextSignature = sourcesSignature(next);
    if (nextSignature === signature) return;
    current = next;
    signature = nextSignature;
    if ((await scheduler.refresh()) > 0) deps.onRegistered();
  };
  return { scheduler, syncOnce };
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
  const roots = projectRootsToScan(deps.workspace, deps.projectRoots(), isSameRealPath, projectSkillsDir, userDir);
  const [workspace, projects] = await Promise.all([
    readWorkspaceScope(deps.workspace, userDir),
    Promise.all(roots.map((root) => readProjectScope(root, userDir))),
  ]);
  return assembleSkillSources(workspace, projects, deps.claimRoot);
}

// The merge the header's Skill menu uses: the workspace's skill wins a name, and a skill switched
// off in claude's settings is left out.
async function readWorkspaceScope(workspace: string, userDir: string): Promise<ScopeSkills> {
  const merged = await discoverSkills({ workspaceRoot: workspace, userDir });
  const projectSlugs = new Set((await collectSkills(projectSkillsDir(workspace))).map((skill) => skill.slug));
  const skills = await Promise.all(
    merged.map((skill) => withSkillMd(skill, projectSlugs.has(skill.slug) ? { scope: "project", dir: workspace } : { scope: "user" }, workspace, userDir)),
  );
  return { root: workspace, skills: skills.filter(isFound) };
}

async function readProjectScope(root: string, userDir: string): Promise<ScopeSkills> {
  const [found, hidden] = await Promise.all([collectSkills(projectSkillsDir(root)), hiddenSkills({ workspaceRoot: root, userSkillsDir: userDir })]);
  const skills = await Promise.all(
    found.filter((skill) => !hidden.has(skill.slug)).map((skill) => withSkillMd(skill, { scope: "project", dir: root }, root, userDir)),
  );
  return { root, skills: skills.filter(isFound) };
}

type DocSource = { scope: "user" } | { scope: "project"; dir: string };

async function withSkillMd(skill: { slug: string; description: string }, source: DocSource, cwd: string, userDir: string): Promise<FoundSkill | null> {
  const rawSkillMd = await readSkillDocOrThrow({ cwds: [cwd], userDir, source, slug: skill.slug });
  return rawSkillMd === null ? null : { ...skill, rawSkillMd };
}

const isFound = (skill: FoundSkill | null): skill is FoundSkill => skill !== null;

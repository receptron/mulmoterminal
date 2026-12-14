// Which skills MulmoTerminal offers to the shared skill scheduler, under which task ids, and in
// what precedence order. Pure: the reading is in skill-schedules.ts.
//
// Two scopes, run differently (#4015):
//   - the WORKSPACE scope is the user-wide skills and the workspace's own `.claude/skills`, merged
//     with the workspace one winning a name, as the header's Skill menu and MulmoClaude both do.
//     Its ids are MulmoClaude's (`skill.<name>`), so on the managed workspace both hosts claim the
//     same windows and run each once between them. Claims are exclusive; the state file both hosts
//     save to is not merged, so one host's save can drop the other's latest run record.
//   - each saved PROJECT's own `.claude/skills` are separate tasks run in that project. A user
//     skill is never repeated per project.
import { frontmatterString, type SkillScheduleSource, type TaskSchedule } from "@mulmoclaude/core/scheduler";
import { parseFrontmatter } from "@mulmoclaude/markdown-utils/markdown/frontmatter";
import { workspaceKey } from "../../infra/fs/workspace-key.js";

/** A SKILL.md as parsed, before it is known where it was read from. */
export interface ParsedSkill {
  slug: string;
  description: string;
  rawSkillMd: string;
}

export interface FoundSkill extends ParsedSkill {
  /** The SKILL.md's path, for an agent that cannot find the skill by name. */
  skillFile: string;
}

/** A schedule source with the file its skill was read from. Core reads only its own fields. */
export interface HostSkillSource extends SkillScheduleSource {
  skillFile: string;
}

export interface ScopeSkills {
  /** Where the scope's skills run: the workspace as configured, a project's real path. */
  root: string;
  /** The same directory through every link: what its task ids are keyed by, so a project reached
   *  by two spellings keeps one history. */
  key: string;
  /** Already merged and in precedence order. */
  skills: readonly FoundSkill[];
}

/** One scope's read: its skills, or why they could not be read. */
export type ScopeRead = ScopeSkills | { root: string; key: string; error: unknown };

export const isFailedRead = (read: ScopeRead): read is { root: string; key: string; error: unknown } => "error" in read;

/** Each scope as read this pass, or, when its read failed, with the skills it last read well — so one
 *  unreadable project neither drops its own tasks nor holds back what every other scope read. Only
 *  the skills are kept: where the scope is comes from this pass. A scope with no good read yet is
 *  left out, and so is one no longer asked for, whatever was read of it before. */
export function settleScopes(reads: readonly ScopeRead[], lastGood: ReadonlyMap<string, ScopeSkills>): ScopeSkills[] {
  return reads.flatMap((read) => {
    if (!isFailedRead(read)) return [read];
    const kept = lastGood.get(read.key);
    return kept ? [{ root: read.root, key: read.key, skills: kept.skills }] : [];
  });
}

/** A SKILL.md as MulmoClaude's discovery reads it: a frontmatter header with a description, or
 *  not a skill. One parse decides both which file owns a name and what is scheduled. */
export function parseFoundSkill(slug: string, rawSkillMd: string): ParsedSkill | null {
  const parsed = parseFrontmatter(rawSkillMd);
  if (!parsed.hasHeader) return null;
  const description = frontmatterString(parsed.meta, "description");
  return description === null ? null : { slug, description, rawSkillMd };
}

/** The workspace scope: user skills, with the workspace's own winning a name. */
export function mergeWorkspaceScope(userSkills: readonly FoundSkill[], workspaceSkills: readonly FoundSkill[]): FoundSkill[] {
  const merged = new Map<string, FoundSkill>();
  [...userSkills, ...workspaceSkills].forEach((skill) => merged.set(skill.slug, skill));
  return [...merged.values()].sort((left, right) => left.slug.localeCompare(right.slug));
}

/** A skill switched off in claude's settings is refused when typed, so it is not scheduled. */
export const withoutHidden = (skills: readonly FoundSkill[], hidden: ReadonlySet<string>): FoundSkill[] => skills.filter((skill) => !hidden.has(skill.slug));

const SKILL_TASK_PREFIX = "skill.";

export const workspaceSkillTaskId = (slug: string): string => `${SKILL_TASK_PREFIX}${slug}`;

/** Keyed by the project's real path, so the same skill in two projects is two tasks with two histories. */
export const projectSkillTaskId = (projectKey: string, slug: string): string => `${SKILL_TASK_PREFIX}${workspaceKey(projectKey)}.${slug}`;

const workspaceDescription = (skill: FoundSkill): string => `Scheduled skill: ${skill.slug} — ${skill.description}`;
const projectDescription = (skill: FoundSkill, root: string): string => `Scheduled skill: ${skill.slug} in ${root} — ${skill.description}`;

/** Every skill as a schedule source, workspace scope first. Claims go to `claimRoot`: the
 *  workspace's state root is the workspace itself when it is the managed one, which is where
 *  MulmoClaude claims the same `skill.<name>` windows. */
export function assembleSkillSources(workspace: ScopeSkills, projects: readonly ScopeSkills[], claimRoot: string): HostSkillSource[] {
  const workspaceSources = workspace.skills.map((skill) => ({
    taskId: workspaceSkillTaskId(skill.slug),
    name: skill.slug,
    description: workspaceDescription(skill),
    rawSkillMd: skill.rawSkillMd,
    claimRoot,
    skillFile: skill.skillFile,
  }));
  const projectSources = projects.flatMap((project) =>
    project.skills.map((skill) => ({
      taskId: projectSkillTaskId(project.key, skill.slug),
      name: skill.slug,
      description: projectDescription(skill, project.root),
      rawSkillMd: skill.rawSkillMd,
      claimRoot,
      cwd: project.root,
      skillFile: skill.skillFile,
    })),
  );
  return [...workspaceSources, ...projectSources];
}

export interface ProjectRoot {
  /** The directory to run in: its real path, so a link retargeted later cannot move the run. */
  cwd: string;
  /** Its real path. */
  key: string;
}

/** The project roots whose own skills are scanned: each once by real path, only those the launcher
 *  would open (`resolveRoot` answers null for a relative, missing or non-directory one), minus the
 *  workspace (its skills are the workspace scope) and any whose skills directory IS the user one
 *  (a project saved at `$HOME`), which would run every user skill a second time. */
export function projectRootsToScan(
  workspace: string,
  roots: readonly string[],
  resolveRoot: (root: string) => ProjectRoot | null,
  realPathOf: (target: string) => string,
  skillsDirOf: (root: string) => string,
  userSkillsDir: string,
): ProjectRoot[] {
  const excluded = new Set([realPathOf(workspace)]);
  const userSkills = realPathOf(userSkillsDir);
  return roots.reduce<ProjectRoot[]>((kept, raw) => {
    const root = resolveRoot(raw);
    if (root === null || excluded.has(root.key) || realPathOf(skillsDirOf(root.cwd)) === userSkills) return kept;
    excluded.add(root.key);
    return [...kept, root];
  }, []);
}

/** What a refresh would see, as one comparable string: a refresh is only asked for when it changes. */
export function sourcesSignature(sources: readonly HostSkillSource[]): string {
  return JSON.stringify(sources.map(({ taskId, rawSkillMd, claimRoot, cwd, skillFile }) => [taskId, rawSkillMd, claimRoot, cwd ?? null, skillFile]));
}

/** An interval shorter than the tick runs once a tick, so that is what is shown. */
export function scheduleAsRun(schedule: TaskSchedule, tickMs: number): TaskSchedule {
  return schedule.type === "interval" && schedule.intervalMs < tickMs ? { ...schedule, intervalMs: tickMs } : schedule;
}

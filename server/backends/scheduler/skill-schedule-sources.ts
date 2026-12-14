// Which skills MulmoTerminal offers to the shared skill scheduler, under which task ids, and in
// what precedence order. Pure: the reading is in skill-schedules.ts.
//
// Two scopes, run differently (#4015):
//   - the WORKSPACE scope is the user-wide skills and the workspace's own `.claude/skills`, merged
//     with the workspace one winning a name, as the header's Skill menu and MulmoClaude both do.
//     Its ids are MulmoClaude's (`skill.<name>`), so on the managed workspace both hosts run one
//     task with one history.
//   - each saved PROJECT's own `.claude/skills` are separate tasks run in that project. A user
//     skill is never repeated per project.
import type { SkillScheduleSource } from "@mulmoclaude/core/scheduler";
import { workspaceKey } from "../../infra/fs/workspace-key.js";

export interface FoundSkill {
  slug: string;
  description: string;
  rawSkillMd: string;
}

export interface ScopeSkills {
  root: string;
  /** Already merged and in precedence order. */
  skills: readonly FoundSkill[];
}

const SKILL_TASK_PREFIX = "skill.";

export const workspaceSkillTaskId = (slug: string): string => `${SKILL_TASK_PREFIX}${slug}`;

/** Keyed by the project's path, so the same skill in two projects is two tasks with two histories. */
export const projectSkillTaskId = (projectRoot: string, slug: string): string => `${SKILL_TASK_PREFIX}${workspaceKey(projectRoot)}.${slug}`;

const workspaceDescription = (skill: FoundSkill): string => `Scheduled skill: ${skill.slug} — ${skill.description}`;
const projectDescription = (skill: FoundSkill, root: string): string => `Scheduled skill: ${skill.slug} in ${root} — ${skill.description}`;

/** Every skill as a schedule source, workspace scope first. Claims go to `claimRoot`: the
 *  workspace's state root is the workspace itself when it is the managed one, which is where
 *  MulmoClaude claims the same `skill.<name>` windows. */
export function assembleSkillSources(workspace: ScopeSkills, projects: readonly ScopeSkills[], claimRoot: string): SkillScheduleSource[] {
  const workspaceSources = workspace.skills.map((skill) => ({
    taskId: workspaceSkillTaskId(skill.slug),
    name: skill.slug,
    description: workspaceDescription(skill),
    rawSkillMd: skill.rawSkillMd,
    claimRoot,
  }));
  const projectSources = projects.flatMap((project) =>
    project.skills.map((skill) => ({
      taskId: projectSkillTaskId(project.root, skill.slug),
      name: skill.slug,
      description: projectDescription(skill, project.root),
      rawSkillMd: skill.rawSkillMd,
      claimRoot,
      cwd: project.root,
    })),
  );
  return [...workspaceSources, ...projectSources];
}

/** The project roots whose own skills are scanned: each once, minus the workspace (its skills are
 *  the workspace scope) and any whose skills directory IS the user one (a project saved at `$HOME`),
 *  which would run every user skill a second time. */
export function projectRootsToScan(
  workspace: string,
  roots: readonly string[],
  isSameDir: (left: string, right: string) => boolean,
  skillsDirOf: (root: string) => string,
  userSkillsDir: string,
): string[] {
  return roots.reduce<string[]>((kept, root) => {
    if (isSameDir(root, workspace) || isSameDir(skillsDirOf(root), userSkillsDir)) return kept;
    if (kept.some((other) => isSameDir(other, root))) return kept;
    return [...kept, root];
  }, []);
}

/** What a refresh would see, as one comparable string: a refresh is only asked for when it changes. */
export function sourcesSignature(sources: readonly SkillScheduleSource[]): string {
  return JSON.stringify(sources.map(({ taskId, rawSkillMd, claimRoot, cwd }) => [taskId, rawSkillMd, claimRoot, cwd ?? null]));
}

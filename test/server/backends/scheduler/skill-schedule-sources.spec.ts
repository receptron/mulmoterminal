import { describe, it, expect } from "vitest";
import path from "node:path";
import {
  assembleSkillSources,
  projectRootsToScan,
  projectSkillTaskId,
  sourcesSignature,
  workspaceSkillTaskId,
  type FoundSkill,
} from "../../../../server/backends/scheduler/skill-schedule-sources.js";

const skill = (slug: string, rawSkillMd = `---\ndescription: ${slug}\nschedule: daily 09:00\n---\n`): FoundSkill => ({ slug, description: slug, rawSkillMd });
const sameDir = (left: string, right: string): boolean => path.resolve(left) === path.resolve(right);
const skillsDirOf = (root: string): string => path.join(root, ".claude", "skills");

describe("skill schedule task ids", () => {
  it("keeps MulmoClaude's id for the workspace scope", () => {
    expect(workspaceSkillTaskId("news")).toBe("skill.news");
  });

  it("gives a project's skill an id of its own per project, stable for one path", () => {
    const first = projectSkillTaskId("/work/alpha", "news");
    expect(first).toMatch(/^skill\..+\.news$/);
    expect(projectSkillTaskId("/work/alpha", "news")).toBe(first);
    expect(projectSkillTaskId("/work/beta", "news")).not.toBe(first);
    expect(projectSkillTaskId("/work/alpha/", "news")).toBe(first);
  });
});

describe("assembleSkillSources", () => {
  it("lists the workspace scope first, then each project's, all claiming under one root", () => {
    const sources = assembleSkillSources({ root: "/ws", skills: [skill("a")] }, [{ root: "/p1", skills: [skill("a"), skill("b")] }], "/state");
    expect(sources.map((source) => [source.taskId, source.name, source.cwd, source.claimRoot])).toEqual([
      ["skill.a", "a", undefined, "/state"],
      [projectSkillTaskId("/p1", "a"), "a", "/p1", "/state"],
      [projectSkillTaskId("/p1", "b"), "b", "/p1", "/state"],
    ]);
  });

  it("describes a workspace skill as MulmoClaude does, and a project's with its directory", () => {
    const [workspace, project] = assembleSkillSources({ root: "/ws", skills: [skill("a")] }, [{ root: "/p1", skills: [skill("a")] }], "/state");
    expect(workspace?.description).toBe("Scheduled skill: a — a");
    expect(project?.description).toBe("Scheduled skill: a in /p1 — a");
  });

  it("is empty when nothing has a skill", () => {
    expect(assembleSkillSources({ root: "/ws", skills: [] }, [], "/state")).toEqual([]);
  });
});

describe("projectRootsToScan", () => {
  const userSkills = "/home/me/.claude/skills";

  it("leaves out the workspace, a project at the home directory, and repeats", () => {
    expect(projectRootsToScan("/ws", ["/ws", "/ws/", "/p1", "/home/me", "/p1/", "/p2"], sameDir, skillsDirOf, userSkills)).toEqual(["/p1", "/p2"]);
  });

  it("answers nothing for no saved project", () => {
    expect(projectRootsToScan("/ws", [], sameDir, skillsDirOf, userSkills)).toEqual([]);
  });
});

describe("sourcesSignature", () => {
  const base = () => assembleSkillSources({ root: "/ws", skills: [skill("a")] }, [{ root: "/p1", skills: [skill("b")] }], "/state");

  it("is the same for the same skills", () => {
    expect(sourcesSignature(base())).toBe(sourcesSignature(base()));
  });

  it("changes with a SKILL.md's text, a skill added or removed, or where it runs", () => {
    const signature = sourcesSignature(base());
    const edited = assembleSkillSources(
      { root: "/ws", skills: [skill("a", "---\ndescription: a\nschedule: daily 10:00\n---\n")] },
      [{ root: "/p1", skills: [skill("b")] }],
      "/state",
    );
    const removed = assembleSkillSources({ root: "/ws", skills: [skill("a")] }, [], "/state");
    const moved = assembleSkillSources({ root: "/ws", skills: [skill("a")] }, [{ root: "/p2", skills: [skill("b")] }], "/state");
    [edited, removed, moved].forEach((sources) => expect(sourcesSignature(sources)).not.toBe(signature));
  });
});

// @vitest-environment node
import { describe, it, expect, afterEach, vi } from "vitest";
import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SKILL_CLAIMS_DIR, claimDirName, type ITaskManager, type TaskDefinition } from "@mulmoclaude/core/scheduler";
import { startSkillSchedules, type SkillSchedules } from "../../../../server/backends/scheduler/skill-schedules.js";
import { projectSkillTaskId } from "../../../../server/backends/scheduler/skill-schedule-sources.js";

const NINE_AM_MS = Date.UTC(2026, 11, 14, 9, 0);
const SESSION_ID = "11111111-1111-1111-1111-111111111111";
const NOOP_LOG = { info: () => {}, warn: () => {}, error: () => {} };

const tempDirs: string[] = [];
const running: SkillSchedules[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeSkill(skillsDir: string, slug: string, frontmatter: string): void {
  mkdirSync(path.join(skillsDir, slug), { recursive: true });
  writeFileSync(path.join(skillsDir, slug, "SKILL.md"), `---\ndescription: ${slug} skill\n${frontmatter}\n---\nbody\n`);
}

function recordingTaskManager(): ITaskManager & { tasks: Map<string, TaskDefinition> } {
  const tasks = new Map<string, TaskDefinition>();
  return {
    tasks,
    registerTask: vi.fn((def: TaskDefinition) => {
      if (tasks.has(def.id)) throw new Error(`Task "${def.id}" is already registered`);
      tasks.set(def.id, def);
    }),
    removeTask: (taskId) => {
      tasks.delete(taskId);
    },
    updateSchedule: () => true,
    start: () => {},
    stop: () => {},
    tick: async () => {},
    listTasks: () => [],
  };
}

function setup() {
  const userDir = path.join(tempDir("mt-skill-home-"), ".claude", "skills");
  const workspace = tempDir("mt-skill-ws-");
  const project = tempDir("mt-skill-proj-");
  const claimRoot = tempDir("mt-skill-state-");
  writeSkill(userDir, "shared", "schedule: daily 09:00");
  writeSkill(userDir, "useronly", "schedule: interval 1h");
  writeSkill(path.join(workspace, ".claude", "skills"), "shared", "schedule: interval 2h");
  writeSkill(path.join(workspace, ".claude", "skills"), "codexy", "schedule: interval 1h\nagent: codex");
  writeSkill(path.join(workspace, ".claude", "skills"), "plain", "");
  writeSkill(path.join(project, ".claude", "skills"), "proj", "schedule: interval 1h");
  const taskManager = recordingTaskManager();
  const spawned: { message: string; cwd: string | undefined }[] = [];
  const onRegistered = vi.fn();
  const schedules = startSkillSchedules({
    taskManager,
    spawnChat: (message, _onComplete, options) => {
      spawned.push({ message, cwd: options?.cwd });
      return SESSION_ID;
    },
    workspace,
    claimRoot,
    projectRoots: () => [workspace, project],
    onRegistered,
    log: NOOP_LOG,
    userDir,
  });
  running.push(schedules);
  return { userDir, workspace, project, claimRoot, taskManager, spawned, onRegistered, schedules };
}

afterEach(() => {
  running.splice(0).forEach((schedules) => schedules.stop());
  tempDirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

describe("startSkillSchedules", () => {
  it("registers the workspace scope (workspace over user) and each project's own skills, claude only", async () => {
    const { project, schedules, onRegistered } = setup();
    await schedules.sync();
    const listed = schedules.list().map((task) => [task.id, task.schedule, task.cwd]);
    expect(listed).toEqual([
      ["skill.shared", { type: "interval", intervalMs: 2 * 3_600_000 }, undefined],
      ["skill.useronly", { type: "interval", intervalMs: 3_600_000 }, undefined],
      [projectSkillTaskId(project, "proj"), { type: "interval", intervalMs: 3_600_000 }, project],
    ]);
    expect(onRegistered).toHaveBeenCalled();
  });

  it("runs a project's skill in that project, and a workspace skill in the workspace, claiming under the state root", async () => {
    const { project, claimRoot, taskManager, spawned, schedules } = setup();
    await schedules.sync();
    const projectTaskId = projectSkillTaskId(project, "proj");
    await taskManager.tasks.get(projectTaskId)?.run({ taskId: projectTaskId, now: new Date(NINE_AM_MS) });
    await taskManager.tasks.get("skill.useronly")?.run({ taskId: "skill.useronly", now: new Date(NINE_AM_MS) });
    expect(spawned).toEqual([
      { message: "/proj", cwd: project },
      { message: "/useronly", cwd: undefined },
    ]);
    expect(readdirSync(path.join(claimRoot, SKILL_CLAIMS_DIR, claimDirName(projectTaskId)))).toEqual([String(NINE_AM_MS)]);
    expect(readdirSync(path.join(project))).toEqual([".claude"]);
  });

  it("asks for no refresh when nothing changed, and re-registers when a SKILL.md is edited", async () => {
    const { workspace, taskManager, schedules } = setup();
    await schedules.sync();
    const registrations = vi.mocked(taskManager.registerTask).mock.calls.length;
    await schedules.sync();
    expect(vi.mocked(taskManager.registerTask).mock.calls).toHaveLength(registrations);
    writeSkill(path.join(workspace, ".claude", "skills"), "shared", "schedule: daily 18:00");
    await schedules.sync();
    expect(schedules.list().find((task) => task.id === "skill.shared")?.schedule).toEqual({ type: "daily", time: "18:00" });
  });

  it("drops a project's skills when the project is no longer saved", async () => {
    const userDir = path.join(tempDir("mt-skill-home-"), ".claude", "skills");
    const workspace = tempDir("mt-skill-ws-");
    const project = tempDir("mt-skill-proj-");
    writeSkill(path.join(project, ".claude", "skills"), "proj", "schedule: interval 1h");
    let roots = [workspace, project];
    const schedules = startSkillSchedules({
      taskManager: recordingTaskManager(),
      spawnChat: () => SESSION_ID,
      workspace,
      claimRoot: tempDir("mt-skill-state-"),
      projectRoots: () => roots,
      onRegistered: () => {},
      log: NOOP_LOG,
      userDir,
    });
    running.push(schedules);
    await schedules.sync();
    expect(schedules.list()).toHaveLength(1);
    roots = [workspace];
    await schedules.sync();
    expect(schedules.list()).toEqual([]);
  });

  it("keeps what is registered when a read fails, and picks up again on the next", async () => {
    const userDir = path.join(tempDir("mt-skill-home-"), ".claude", "skills");
    const workspace = tempDir("mt-skill-ws-");
    writeSkill(path.join(workspace, ".claude", "skills"), "kept", "schedule: interval 1h");
    let failing = false;
    const schedules = startSkillSchedules({
      taskManager: recordingTaskManager(),
      spawnChat: () => SESSION_ID,
      workspace,
      claimRoot: tempDir("mt-skill-state-"),
      projectRoots: () => {
        if (failing) throw new Error("projects unreadable");
        return [];
      },
      onRegistered: () => {},
      log: NOOP_LOG,
      userDir,
    });
    running.push(schedules);
    await schedules.sync();
    failing = true;
    writeSkill(path.join(workspace, ".claude", "skills"), "kept", "schedule: interval 2h");
    await schedules.sync();
    expect(schedules.list().map((task) => [task.id, task.schedule])).toEqual([["skill.kept", { type: "interval", intervalMs: 3_600_000 }]]);
    failing = false;
    await schedules.sync();
    expect(schedules.list().map((task) => [task.id, task.schedule])).toEqual([["skill.kept", { type: "interval", intervalMs: 7_200_000 }]]);
  });

  it("does not tell the scheduler to run when no skill is scheduled", async () => {
    const onRegistered = vi.fn();
    const schedules = startSkillSchedules({
      taskManager: recordingTaskManager(),
      spawnChat: () => SESSION_ID,
      workspace: tempDir("mt-skill-ws-"),
      claimRoot: tempDir("mt-skill-state-"),
      projectRoots: () => [],
      onRegistered,
      log: NOOP_LOG,
      userDir: path.join(tempDir("mt-skill-home-"), ".claude", "skills"),
    });
    running.push(schedules);
    await schedules.sync();
    expect(onRegistered).not.toHaveBeenCalled();
  });
});

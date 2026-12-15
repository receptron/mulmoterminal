// @vitest-environment node
import { describe, it, expect, afterEach, vi } from "vitest";
import { chmodSync, mkdtempSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SKILL_CLAIMS_DIR, claimDirName, recordExternalRun, type ITaskManager, type TaskDefinition } from "@mulmoclaude/core/scheduler";
import { startSkillSchedules, type SkillSchedules, type SkillSchedulesDeps } from "../../../../server/backends/scheduler/skill-schedules.js";
import { MAX_SKILL_DOC_BYTES } from "../../../../server/backends/skills/skillCatalog.js";
import { canonicalPath } from "../../../../server/infra/fs/canonical-path.js";
import { projectSkillTaskId } from "../../../../server/backends/scheduler/skill-schedule-sources.js";

// Watched, not replaced: a run that cannot start must still be filed as its window's run.
vi.mock("@mulmoclaude/core/scheduler", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@mulmoclaude/core/scheduler")>();
  return { ...actual, recordExternalRun: vi.fn(actual.recordExternalRun) };
});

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
  writeSkill(path.join(workspace, ".claude", "skills"), "agyish", "schedule: interval 1h\nagent: antigravity");
  writeSkill(path.join(workspace, ".claude", "skills"), "plain", "");
  writeSkill(path.join(project, ".claude", "skills"), "proj", "schedule: interval 1h");
  const taskManager = recordingTaskManager();
  const spawned: { message: string; cwd: string | undefined; agent: string | undefined }[] = [];
  const onRegistered = vi.fn();
  const schedules = startSkillSchedules({
    taskManager,
    spawnChat: (message, _onComplete, options) => {
      spawned.push({ message, cwd: options?.cwd, agent: options?.agent });
      return SESSION_ID;
    },
    workspace,
    claimRoot,
    projectRoots: () => [workspace, project],
    stateReady: async () => true,
    onRegistered,
    log: NOOP_LOG,
    userDir,
  });
  running.push(schedules);
  return { userDir, workspace, project, claimRoot, taskManager, spawned, onRegistered, schedules };
}

/** A schedules instance over fresh directories, with `overrides` replacing any dependency. */
function startWith(overrides: Partial<SkillSchedulesDeps> = {}) {
  const deps: SkillSchedulesDeps = {
    taskManager: recordingTaskManager(),
    spawnChat: () => SESSION_ID,
    workspace: tempDir("mt-skill-ws-"),
    claimRoot: tempDir("mt-skill-state-"),
    projectRoots: () => [],
    stateReady: async () => true,
    onRegistered: () => {},
    log: NOOP_LOG,
    userDir: path.join(tempDir("mt-skill-home-"), ".claude", "skills"),
    ...overrides,
  };
  const schedules = startSkillSchedules(deps);
  running.push(schedules);
  return { deps, schedules };
}

const POSIX = process.platform !== "win32";
const AS_ROOT = typeof process.getuid === "function" && process.getuid() === 0;

afterEach(() => {
  running.splice(0).forEach((schedules) => schedules.stop());
  tempDirs.splice(0).forEach((dir) => {
    chmodSync(dir, 0o755);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("startSkillSchedules", () => {
  it("registers the workspace scope (workspace over user) and each project's own skills, for every agent that can run here", async () => {
    const { project, schedules, onRegistered } = setup();
    await schedules.sync();
    const listed = schedules.list().map((task) => [task.id, task.schedule, task.cwd]);
    expect(listed).toEqual([
      ["skill.agyish", { type: "interval", intervalMs: 3_600_000 }, undefined],
      ["skill.codexy", { type: "interval", intervalMs: 3_600_000 }, undefined],
      ["skill.shared", { type: "interval", intervalMs: 2 * 3_600_000 }, undefined],
      ["skill.useronly", { type: "interval", intervalMs: 3_600_000 }, undefined],
      [projectSkillTaskId(canonicalPath(project), "proj"), { type: "interval", intervalMs: 3_600_000 }, canonicalPath(project)],
    ]);
    expect(onRegistered).toHaveBeenCalled();
  });

  it("runs a project's skill in that project, and a workspace skill in the workspace, claiming under the state root", async () => {
    const { project, claimRoot, taskManager, spawned, schedules } = setup();
    await schedules.sync();
    const projectTaskId = projectSkillTaskId(canonicalPath(project), "proj");
    await taskManager.tasks.get(projectTaskId)?.run({ taskId: projectTaskId, now: new Date(NINE_AM_MS) });
    await taskManager.tasks.get("skill.useronly")?.run({ taskId: "skill.useronly", now: new Date(NINE_AM_MS) });
    expect(spawned).toEqual([
      { message: "/proj", cwd: canonicalPath(project), agent: "claude" },
      { message: "/useronly", cwd: undefined, agent: "claude" },
    ]);
    expect(readdirSync(path.join(claimRoot, SKILL_CLAIMS_DIR, claimDirName(projectTaskId)))).toEqual([String(NINE_AM_MS)]);
    expect(readdirSync(path.join(project))).toEqual([".claude"]);
  });

  // codex cannot find a user or project skill by name (it reads only its own skills root), so its
  // run is pointed at the SKILL.md the scan read.
  it("runs a codex skill as a codex chat pointed at its SKILL.md", async () => {
    const { workspace, taskManager, spawned, schedules } = setup();
    await schedules.sync();
    await taskManager.tasks.get("skill.codexy")?.run({ taskId: "skill.codexy", now: new Date(NINE_AM_MS) });
    const skillFile = path.join(workspace, ".claude", "skills", "codexy", "SKILL.md");
    expect(spawned).toEqual([
      { message: `Use the "codexy" skill: read ${JSON.stringify(skillFile)} and follow its instructions.`, cwd: undefined, agent: "codex" },
    ]);
  });

  it("runs a project's codex skill in that project, pointed at the project's SKILL.md", async () => {
    const { project, taskManager, spawned, schedules } = setup();
    writeSkill(path.join(project, ".claude", "skills"), "projcodex", "schedule: interval 1h\nagent: codex");
    await schedules.sync();
    const taskId = projectSkillTaskId(canonicalPath(project), "projcodex");
    await taskManager.tasks.get(taskId)?.run({ taskId, now: new Date(NINE_AM_MS) });
    const skillFile = path.join(canonicalPath(project), ".claude", "skills", "projcodex", "SKILL.md");
    expect(spawned).toEqual([
      { message: `Use the "projcodex" skill: read ${JSON.stringify(skillFile)} and follow its instructions.`, cwd: canonicalPath(project), agent: "codex" },
    ]);
  });

  // An antigravity run is refused when its hooks file cannot report the turn end: the spawn rejects
  // after the scheduler has dispatched it, and the window is still filed as a failed run.
  it("files an antigravity run its spawn refuses as failed", async () => {
    const workspace = tempDir("mt-skill-ws-");
    writeSkill(path.join(workspace, ".claude", "skills"), "agy", "schedule: interval 1h\nagent: antigravity");
    const taskManager = recordingTaskManager();
    const spawnChat = vi.fn<SkillSchedulesDeps["spawnChat"]>(async () => Promise.reject(new Error("antigravity run refused")));
    const { schedules } = startWith({ taskManager, workspace, spawnChat });
    await schedules.sync();
    vi.mocked(recordExternalRun).mockClear();
    await expect(taskManager.tasks.get("skill.agy")?.run({ taskId: "skill.agy", now: new Date(NINE_AM_MS) })).rejects.toThrow("antigravity run refused");
    expect(spawnChat.mock.calls[0]?.[2]).toEqual({ cwd: undefined, agent: "antigravity" });
    expect(vi.mocked(recordExternalRun).mock.calls.map(([run]) => [run.id, run.errorMessage])).toEqual([["skill.agy", "antigravity run refused"]]);
  });

  // Typing folds a run of spaces into one, so codex would be told a path that does not exist.
  it("files a codex run whose SKILL.md path cannot be typed as failed, without starting it", async () => {
    const workspace = tempDir("mt skill  ws-");
    writeSkill(path.join(workspace, ".claude", "skills"), "spaced", "schedule: interval 1h\nagent: codex");
    const taskManager = recordingTaskManager();
    const spawnChat = vi.fn(() => SESSION_ID);
    const { schedules } = startWith({ taskManager, workspace, spawnChat });
    await schedules.sync();
    vi.mocked(recordExternalRun).mockClear();
    await expect(taskManager.tasks.get("skill.spaced")?.run({ taskId: "skill.spaced", now: new Date(NINE_AM_MS) })).rejects.toThrow();
    expect(spawnChat).not.toHaveBeenCalled();
    expect(vi.mocked(recordExternalRun).mock.calls.map(([run]) => [run.id, typeof run.errorMessage])).toEqual([["skill.spaced", "string"]]);
  });

  // Core waits for in-flight claims before swapping registrations. A run claimed in that wait belongs
  // to the task core registered, so it must follow the file that task was planned from, not the one a
  // newer scan put under its id. Core logs each skipped skill just before that wait, which is where
  // this test starts the old task's run (a skill whose schedule cannot be parsed is always skipped).
  it("runs a task claimed during a refresh from the file it was planned from", async () => {
    const userDir = path.join(tempDir("mt-skill-home-"), ".claude", "skills");
    const workspace = tempDir("mt-skill-ws-");
    writeSkill(userDir, "twin", "schedule: interval 1h\nagent: codex");
    writeSkill(path.join(workspace, ".claude", "skills"), "broken", "schedule: whenever");
    const taskManager = recordingTaskManager();
    const messages: string[] = [];
    let startOldRun: (() => void) | null = null;
    let oldRun: Promise<void> | undefined;
    const { schedules } = startWith({
      taskManager,
      workspace,
      userDir,
      spawnChat: (message) => {
        messages.push(message);
        return SESSION_ID;
      },
      log: {
        ...NOOP_LOG,
        warn: () => {
          const start = startOldRun;
          startOldRun = null;
          start?.();
        },
      },
    });
    await schedules.sync();
    const oldTask = taskManager.tasks.get("skill.twin");
    startOldRun = () => {
      oldRun = oldTask?.run({ taskId: "skill.twin", now: new Date(NINE_AM_MS) });
    };
    writeSkill(path.join(workspace, ".claude", "skills"), "twin", "schedule: interval 1h\nagent: codex");
    await schedules.sync();
    await oldRun;
    expect(oldRun).toBeDefined();
    expect(messages).toEqual([`Use the "twin" skill: read ${JSON.stringify(path.join(userDir, "twin", "SKILL.md"))} and follow its instructions.`]);
  });

  // The user skill and the workspace skill of one name have the same text: only the file differs, and
  // the codex run must follow the workspace's, which is the one that wins the name.
  it("re-registers when a workspace skill takes over a user skill's name with the same text", async () => {
    const { userDir, workspace, taskManager, spawned, schedules } = setup();
    writeSkill(userDir, "twin", "schedule: interval 1h\nagent: codex");
    await schedules.sync();
    writeSkill(path.join(workspace, ".claude", "skills"), "twin", "schedule: interval 1h\nagent: codex");
    await schedules.sync();
    await taskManager.tasks.get("skill.twin")?.run({ taskId: "skill.twin", now: new Date(NINE_AM_MS) });
    expect(spawned.map((run) => run.message)).toEqual([
      `Use the "twin" skill: read ${JSON.stringify(path.join(workspace, ".claude", "skills", "twin", "SKILL.md"))} and follow its instructions.`,
    ]);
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
      stateReady: async () => true,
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
      stateReady: async () => true,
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
      stateReady: async () => true,
      onRegistered,
      log: NOOP_LOG,
      userDir: path.join(tempDir("mt-skill-home-"), ".claude", "skills"),
    });
    running.push(schedules);
    await schedules.sync();
    expect(onRegistered).not.toHaveBeenCalled();
  });

  // The case the menu's line scanner got wrong: a workspace SKILL.md whose description key is
  // quoted still owns the name, so the user's scheduled skill of that name does not run.
  it("lets an unscheduled workspace skill with a quoted description key shadow the user's scheduled one", async () => {
    const userDir = path.join(tempDir("mt-skill-home-"), ".claude", "skills");
    const workspace = tempDir("mt-skill-ws-");
    writeSkill(userDir, "news", "schedule: daily 09:00");
    mkdirSync(path.join(workspace, ".claude", "skills", "news"), { recursive: true });
    writeFileSync(path.join(workspace, ".claude", "skills", "news", "SKILL.md"), '---\n"description": local\n---\nbody\n');
    const { schedules } = startWith({ workspace, userDir });
    await schedules.sync();
    expect(schedules.list()).toEqual([]);
  });

  it.skipIf(!POSIX || AS_ROOT)("keeps what is registered when a skills directory cannot be read", async () => {
    const workspace = tempDir("mt-skill-ws-");
    const skillsDir = path.join(workspace, ".claude", "skills");
    writeSkill(skillsDir, "kept", "schedule: interval 1h");
    const { schedules } = startWith({ workspace });
    await schedules.sync();
    chmodSync(skillsDir, 0o000);
    await schedules.sync();
    chmodSync(skillsDir, 0o755);
    expect(schedules.list().map((task) => task.id)).toEqual(["skill.kept"]);
  });

  // A relative path that names a real project from this process's directory: only the launcher's
  // rule refuses it. On Windows it is made under that directory, since a temp dir on another drive
  // has no relative path from it; elsewhere in the temp dir, where no docs-read trace sees it.
  it("does not scan or run in a saved project the launcher would refuse", async () => {
    const project = mkdtempSync(path.join(POSIX ? tmpdir() : process.cwd(), ".mt-skill-rel-"));
    tempDirs.push(project);
    writeSkill(path.join(project, ".claude", "skills"), "proj", "schedule: interval 1h");
    const relative = path.relative(process.cwd(), project);
    expect(path.isAbsolute(relative)).toBe(false);
    const { schedules } = startWith({ projectRoots: () => [relative, path.join(tmpdir(), "mt-no-such-project-dir")] });
    await schedules.sync();
    expect(schedules.list()).toEqual([]);
  });

  it("does not schedule a skill switched off in claude's settings", async () => {
    const workspace = tempDir("mt-skill-ws-");
    writeSkill(path.join(workspace, ".claude", "skills"), "quiet", "schedule: interval 1h");
    writeSkill(path.join(workspace, ".claude", "skills"), "loud", "schedule: interval 1h");
    writeFileSync(path.join(workspace, ".claude", "settings.local.json"), JSON.stringify({ skillOverrides: { quiet: "off" } }));
    const { schedules } = startWith({ workspace });
    await schedules.sync();
    expect(schedules.list().map((task) => task.id)).toEqual(["skill.loud"]);
  });

  it("does not schedule a project's skill switched off in that project's settings", async () => {
    const project = tempDir("mt-skill-proj-");
    writeSkill(path.join(project, ".claude", "skills"), "quiet", "schedule: interval 1h");
    writeFileSync(path.join(project, ".claude", "settings.json"), JSON.stringify({ skillOverrides: { quiet: "off" } }));
    const { schedules } = startWith({ projectRoots: () => [project] });
    await schedules.sync();
    expect(schedules.list()).toEqual([]);
  });

  it.skipIf(!POSIX)("gives a project reached through a link the id and the directory of its real path", async () => {
    const project = tempDir("mt-skill-proj-");
    writeSkill(path.join(project, ".claude", "skills"), "proj", "schedule: interval 1h");
    const alias = path.join(tempDir("mt-skill-alias-"), "link");
    symlinkSync(project, alias);
    const { schedules } = startWith({ projectRoots: () => [alias, project] });
    await schedules.sync();
    // Run in the real path, not through the link, which could be pointed elsewhere later.
    expect(schedules.list().map((task) => [task.id, task.cwd])).toEqual([[projectSkillTaskId(canonicalPath(project), "proj"), canonicalPath(project)]]);
  });

  it("registers nothing until the saved state is loaded, then registers on the next pass", async () => {
    const workspace = tempDir("mt-skill-ws-");
    writeSkill(path.join(workspace, ".claude", "skills"), "waits", "schedule: interval 1h");
    let ready = false;
    const onRegistered = vi.fn();
    const { schedules } = startWith({ workspace, stateReady: async () => ready, onRegistered });
    await schedules.sync();
    expect(schedules.list()).toEqual([]);
    expect(onRegistered).not.toHaveBeenCalled();
    ready = true;
    await schedules.sync();
    expect(schedules.list().map((task) => task.id)).toEqual(["skill.waits"]);
    expect(onRegistered).toHaveBeenCalled();
  });

  it("does not wait for the state when no skill is scheduled", async () => {
    const stateReady = vi.fn(async () => true);
    const { schedules } = startWith({ stateReady });
    await schedules.sync();
    expect(stateReady).not.toHaveBeenCalled();
  });

  it("unregisters its skills when stopped, and a pass after that registers nothing", async () => {
    const workspace = tempDir("mt-skill-ws-");
    writeSkill(path.join(workspace, ".claude", "skills"), "gone", "schedule: interval 1h");
    const taskManager = recordingTaskManager();
    const { schedules } = startWith({ workspace, taskManager });
    await schedules.sync();
    expect([...taskManager.tasks.keys()]).toEqual(["skill.gone"]);
    schedules.stop();
    await vi.waitFor(() => expect(taskManager.tasks.size).toBe(0));
    writeSkill(path.join(workspace, ".claude", "skills"), "later", "schedule: interval 2h");
    await schedules.sync();
    expect(taskManager.tasks.size).toBe(0);
  });

  it("keeps an unreadable project's last tasks without holding back what other scopes read", async () => {
    const workspace = tempDir("mt-skill-ws-");
    const keep = tempDir("mt-skill-proj-");
    const drop = tempDir("mt-skill-proj-");
    writeSkill(path.join(workspace, ".claude", "skills"), "ws", "schedule: interval 1h");
    writeSkill(path.join(keep, ".claude", "skills"), "keep", "schedule: interval 1h");
    writeSkill(path.join(drop, ".claude", "skills"), "drop", "schedule: interval 1h");
    let roots = [keep, drop];
    const { schedules } = startWith({ workspace, projectRoots: () => roots });
    await schedules.sync();
    expect(schedules.list()).toHaveLength(3);
    mkdirSync(path.join(keep, ".claude", "settings.json"));
    writeFileSync(path.join(workspace, ".claude", "settings.json"), JSON.stringify({ skillOverrides: { ws: "off" } }));
    roots = [keep];
    await schedules.sync();
    expect(schedules.list().map((task) => task.id)).toEqual([projectSkillTaskId(canonicalPath(keep), "keep")]);
  });

  it("registers the readable scopes on a first pass where one project cannot be read", async () => {
    const workspace = tempDir("mt-skill-ws-");
    const broken = tempDir("mt-skill-proj-");
    writeSkill(path.join(workspace, ".claude", "skills"), "ws", "schedule: interval 1h");
    writeSkill(path.join(broken, ".claude", "skills"), "never", "schedule: interval 1h");
    mkdirSync(path.join(broken, ".claude", "settings.json"));
    const { schedules } = startWith({ workspace, projectRoots: () => [broken] });
    await schedules.sync();
    expect(schedules.list().map((task) => task.id)).toEqual(["skill.ws"]);
  });

  it("does not ask for the saved state once stopped, even with a pass under way", async () => {
    const workspace = tempDir("mt-skill-ws-");
    writeSkill(path.join(workspace, ".claude", "skills"), "late", "schedule: interval 1h");
    const stateReady = vi.fn(async () => true);
    const { schedules } = startWith({ workspace, stateReady });
    const stopped = schedules.stop();
    await schedules.sync();
    await stopped;
    expect(stateReady).not.toHaveBeenCalled();
    expect(schedules.list()).toEqual([]);
  });

  it("starts no pass until the previous instance's teardown has settled", async () => {
    const workspace = tempDir("mt-skill-ws-");
    writeSkill(path.join(workspace, ".claude", "skills"), "next", "schedule: interval 1h");
    const settle: Array<() => void> = [];
    const teardown = new Promise<undefined>((resolve) => settle.push(() => resolve(undefined)));
    const projectRoots = vi.fn((): string[] => []);
    const { schedules } = startWith({ workspace, projectRoots, after: teardown.then(() => undefined) });
    await new Promise((resolve) => setImmediate(resolve));
    expect(projectRoots).not.toHaveBeenCalled();
    settle.forEach((resolve) => resolve());
    await schedules.sync();
    expect(schedules.list().map((task) => task.id)).toEqual(["skill.next"]);
  });

  it("unregisters every skill when a later load fails, and registers again once one succeeds", async () => {
    const workspace = tempDir("mt-skill-ws-");
    const skills = path.join(workspace, ".claude", "skills");
    writeSkill(skills, "gone", "schedule: interval 1h");
    writeSkill(skills, "stays", "schedule: interval 1h");
    let ready = true;
    const { schedules } = startWith({ workspace, stateReady: async () => ready });
    await schedules.sync();
    expect(schedules.list()).toHaveLength(2);
    ready = false;
    rmSync(path.join(skills, "gone"), { recursive: true });
    await schedules.sync();
    expect(schedules.list()).toEqual([]);
    ready = true;
    await schedules.sync();
    expect(schedules.list().map((task) => task.id)).toEqual(["skill.stays"]);
  });

  it("lets a workspace SKILL.md whose frontmatter runs past the cap keep its name, unscheduled", async () => {
    const userDir = path.join(tempDir("mt-skill-home-"), ".claude", "skills");
    const workspace = tempDir("mt-skill-ws-");
    writeSkill(userDir, "news", "schedule: daily 09:00");
    mkdirSync(path.join(workspace, ".claude", "skills", "news"), { recursive: true });
    const longComment = `# ${"x".repeat(MAX_SKILL_DOC_BYTES)}`;
    writeFileSync(path.join(workspace, ".claude", "skills", "news", "SKILL.md"), `---\ndescription: local\n${longComment}\n---\nbody\n`);
    const { schedules } = startWith({ workspace, userDir });
    await schedules.sync();
    expect(schedules.list()).toEqual([]);
  });

  it("lets the user's skill run when the workspace's oversized SKILL.md has a closed header with no description", async () => {
    const userDir = path.join(tempDir("mt-skill-home-"), ".claude", "skills");
    const workspace = tempDir("mt-skill-ws-");
    writeSkill(userDir, "news", "schedule: daily 09:00");
    mkdirSync(path.join(workspace, ".claude", "skills", "news"), { recursive: true });
    writeFileSync(path.join(workspace, ".claude", "skills", "news", "SKILL.md"), `---\ntitle: t\n---\n${"x".repeat(MAX_SKILL_DOC_BYTES)}`);
    const { schedules } = startWith({ workspace, userDir });
    await schedules.sync();
    expect(schedules.list().map((task) => task.id)).toEqual(["skill.news"]);
  });

  it("starts nothing until every earlier instance in a chain of replacements has torn down", async () => {
    const workspace = tempDir("mt-skill-ws-");
    writeSkill(path.join(workspace, ".claude", "skills"), "last", "schedule: interval 1h");
    const settle: Array<() => void> = [];
    const firstTeardown = new Promise<undefined>((resolve) => settle.push(() => resolve(undefined)));
    const middle = startWith({ workspace, after: firstTeardown.then(() => undefined) });
    const projectRoots = vi.fn((): string[] => []);
    const { schedules } = startWith({ workspace, projectRoots, after: middle.schedules.stop() });
    await new Promise((resolve) => setImmediate(resolve));
    expect(projectRoots).not.toHaveBeenCalled();
    settle.forEach((resolve) => resolve());
    await schedules.sync();
    expect(projectRoots).toHaveBeenCalled();
    expect(schedules.list().map((task) => task.id)).toEqual(["skill.last"]);
  });

  it("reads the skills again every minute on its own", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const projectRoots = vi.fn((): string[] => []);
      const { schedules } = startWith({ projectRoots });
      await schedules.sync();
      const passes = projectRoots.mock.calls.length;
      vi.advanceTimersByTime(60_000);
      await schedules.sync();
      expect(projectRoots.mock.calls).toHaveLength(passes + 2);
    } finally {
      vi.useRealTimers();
    }
  });
});

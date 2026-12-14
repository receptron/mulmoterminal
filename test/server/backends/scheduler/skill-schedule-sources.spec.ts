// @vitest-environment node
// A synthetic filesystem of POSIX paths, on every platform: the functions under test do no path work.
import { describe, it, expect } from "vitest";
import { posix as path } from "node:path";
import {
  assembleSkillSources,
  mergeWorkspaceScope,
  parseFoundSkill,
  projectRootsToScan,
  projectSkillTaskId,
  sourcesSignature,
  workspaceSkillTaskId,
  scheduleAsRun,
  settleScopes,
  withoutHidden,
  type FoundSkill,
  type ProjectRoot,
} from "../../../../server/backends/scheduler/skill-schedule-sources.js";

const skill = (slug: string, rawSkillMd = `---\ndescription: ${slug}\nschedule: daily 09:00\n---\n`): FoundSkill => ({
  slug,
  description: slug,
  rawSkillMd,
  skillFile: `/skills/${slug}/SKILL.md`,
});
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
    const sources = assembleSkillSources(
      { root: "/ws", key: "/ws", skills: [skill("a")] },
      [{ root: "/p1", key: "/real/p1", skills: [skill("a"), skill("b")] }],
      "/state",
    );
    expect(sources.map((source) => [source.taskId, source.name, source.cwd, source.claimRoot])).toEqual([
      ["skill.a", "a", undefined, "/state"],
      [projectSkillTaskId("/real/p1", "a"), "a", "/p1", "/state"],
      [projectSkillTaskId("/real/p1", "b"), "b", "/p1", "/state"],
    ]);
  });

  it("describes a workspace skill as MulmoClaude does, and a project's with its directory", () => {
    const [workspace, project] = assembleSkillSources(
      { root: "/ws", key: "/ws", skills: [skill("a")] },
      [{ root: "/p1", key: "/real/p1", skills: [skill("a")] }],
      "/state",
    );
    expect(workspace?.description).toBe("Scheduled skill: a — a");
    expect(project?.description).toBe("Scheduled skill: a in /p1 — a");
  });

  it("is empty when nothing has a skill", () => {
    expect(assembleSkillSources({ root: "/ws", key: "/ws", skills: [] }, [], "/state")).toEqual([]);
  });
});

describe("projectRootsToScan", () => {
  const userSkills = "/home/me/.claude/skills";
  // A link: `/alias` is `/p1`. A relative or missing path is one the launcher would refuse.
  const realPathOf = (target: string): string => path.resolve(target).replace(/^\/alias(?=\/|$)/, "/p1");
  const resolveRoot = (raw: string): ProjectRoot | null => {
    if (!path.isAbsolute(raw) || raw.startsWith("/gone")) return null;
    const cwd = path.resolve(raw);
    return { cwd, key: realPathOf(cwd) };
  };
  const scan = (roots: string[]) => projectRootsToScan("/ws", roots, resolveRoot, realPathOf, skillsDirOf, userSkills);

  it("leaves out the workspace, a project at the home directory, and repeats", () => {
    expect(scan(["/ws", "/ws/", "/p1", "/home/me", "/p1/", "/p2"]).map((root) => root.cwd)).toEqual(["/p1", "/p2"]);
  });

  it("leaves out a root the launcher would not open: relative, or gone", () => {
    expect(scan(["repo", "./p1", "/gone/x", "/p2"]).map((root) => root.cwd)).toEqual(["/p2"]);
  });

  it("keys a project by its real path, so a link and its target are one project", () => {
    expect(scan(["/alias", "/p1"])).toEqual([{ cwd: "/alias", key: "/p1" }]);
    expect(projectSkillTaskId(scan(["/alias"])[0]?.key ?? "", "news")).toBe(projectSkillTaskId(scan(["/p1"])[0]?.key ?? "", "news"));
  });

  it("answers nothing for no saved project", () => {
    expect(scan([])).toEqual([]);
  });
});

describe("parseFoundSkill", () => {
  it("reads the description the way MulmoClaude does, quoted keys and block scalars included", () => {
    expect(parseFoundSkill("news", '---\n"description": local\n---\nbody')?.description).toBe("local");
    expect(parseFoundSkill("news", "---\ndescription: |\n  two\n  lines\n---\n")?.description).toBe("two\nlines\n");
  });

  it("is not a skill without a header or a description", () => {
    expect(parseFoundSkill("news", "no header")).toBeNull();
    expect(parseFoundSkill("news", "---\nschedule: interval 1h\n---\n")).toBeNull();
    expect(parseFoundSkill("news", "---\ndescription: [a, b]\n---\n")).toBeNull();
    expect(parseFoundSkill("news", "")).toBeNull();
  });
});

describe("mergeWorkspaceScope", () => {
  it("lets the workspace's skill win a name, scheduled or not, and sorts by slug", () => {
    const user = [skill("news", "---\ndescription: u\nschedule: daily 09:00\n---\n"), skill("b")];
    const workspace = [skill("news", "---\ndescription: w\n---\n"), skill("a")];
    expect(mergeWorkspaceScope(user, workspace).map((found) => [found.slug, found.description])).toEqual([
      ["a", "a"],
      ["b", "b"],
      ["news", "news"],
    ]);
    expect(mergeWorkspaceScope(user, workspace).find((found) => found.slug === "news")?.rawSkillMd).toContain("description: w");
  });

  it("is empty for no skills", () => {
    expect(mergeWorkspaceScope([], [])).toEqual([]);
  });
});

describe("withoutHidden", () => {
  it("leaves out exactly the hidden slugs", () => {
    expect(withoutHidden([skill("a"), skill("b")], new Set(["b", "c"])).map((found) => found.slug)).toEqual(["a"]);
    expect(withoutHidden([], new Set(["a"]))).toEqual([]);
    expect(withoutHidden([skill("a")], new Set())).toHaveLength(1);
  });
});

describe("settleScopes", () => {
  const good = (key: string, slugs: string[]) => ({ root: key, key, skills: slugs.map((slug) => skill(slug)) });
  const failed = (key: string) => ({ root: key, key, error: new Error("EACCES") });

  it("takes each good read, the last good read of a failed one, and drops a failed one never read", () => {
    const lastGood = new Map([["/b", good("/b", ["old"])]]);
    const settled = settleScopes([good("/a", ["a"]), failed("/b"), failed("/c")], lastGood);
    expect(settled.map((scope) => [scope.key, scope.skills.map((found) => found.slug)])).toEqual([
      ["/a", ["a"]],
      ["/b", ["old"]],
    ]);
  });

  it("keeps only the skills of a last good read: where the scope is comes from this pass", () => {
    const lastGood = new Map([["/real", { root: "/old-link", key: "/real", skills: [skill("kept")] }]]);
    expect(settleScopes([{ root: "/real", key: "/real", error: new Error("EIO") }], lastGood)).toEqual([
      { root: "/real", key: "/real", skills: [skill("kept")] },
    ]);
  });

  it("prefers this pass's good read over the last one, and drops a scope not asked for", () => {
    const lastGood = new Map([
      ["/a", good("/a", ["old"])],
      ["/gone", good("/gone", ["g"])],
    ]);
    expect(settleScopes([good("/a", [])], lastGood)).toEqual([good("/a", [])]);
    expect(settleScopes([], lastGood)).toEqual([]);
  });
});

describe("scheduleAsRun", () => {
  const TICK_MS = 60_000;
  it("raises an interval under one tick to one tick and leaves the rest alone", () => {
    expect(scheduleAsRun({ type: "interval", intervalMs: 10_000 }, TICK_MS)).toEqual({ type: "interval", intervalMs: TICK_MS });
    expect(scheduleAsRun({ type: "interval", intervalMs: TICK_MS - 1 }, TICK_MS)).toEqual({ type: "interval", intervalMs: TICK_MS });
    expect(scheduleAsRun({ type: "interval", intervalMs: TICK_MS }, TICK_MS)).toEqual({ type: "interval", intervalMs: TICK_MS });
    expect(scheduleAsRun({ type: "interval", intervalMs: 3_600_000 }, TICK_MS)).toEqual({ type: "interval", intervalMs: 3_600_000 });
    expect(scheduleAsRun({ type: "daily", time: "09:00" }, TICK_MS)).toEqual({ type: "daily", time: "09:00" });
  });
});

describe("sourcesSignature", () => {
  const base = () =>
    assembleSkillSources({ root: "/ws", key: "/ws", skills: [skill("a")] }, [{ root: "/p1", key: "/real/p1", skills: [skill("b")] }], "/state");

  it("is the same for the same skills", () => {
    expect(sourcesSignature(base())).toBe(sourcesSignature(base()));
  });

  // A user skill shadowed by a byte-identical workspace one: same text, same id, another file, which
  // a codex run is pointed at.
  it("changes when only the file a skill was read from changes", () => {
    const signature = sourcesSignature(base());
    const relocated = assembleSkillSources(
      { root: "/ws", key: "/ws", skills: [{ ...skill("a"), skillFile: "/ws/.claude/skills/a/SKILL.md" }] },
      [{ root: "/p1", key: "/real/p1", skills: [skill("b")] }],
      "/state",
    );
    expect(sourcesSignature(relocated)).not.toBe(signature);
  });

  it("changes with a SKILL.md's text, a skill added or removed, or where it runs", () => {
    const signature = sourcesSignature(base());
    const edited = assembleSkillSources(
      { root: "/ws", key: "/ws", skills: [skill("a", "---\ndescription: a\nschedule: daily 10:00\n---\n")] },
      [{ root: "/p1", key: "/real/p1", skills: [skill("b")] }],
      "/state",
    );
    const removed = assembleSkillSources({ root: "/ws", key: "/ws", skills: [skill("a")] }, [], "/state");
    const moved = assembleSkillSources({ root: "/ws", key: "/ws", skills: [skill("a")] }, [{ root: "/p2", key: "/real/p2", skills: [skill("b")] }], "/state");
    [edited, removed, moved].forEach((sources) => expect(sourcesSignature(sources)).not.toBe(signature));
  });
});

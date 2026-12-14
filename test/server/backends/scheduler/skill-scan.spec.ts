// @vitest-environment node
// The scheduler's own reader of a skills directory: only absence is absence, and nothing it reads
// can stall it or make it read without bound.
import { describe, it, expect, afterEach } from "vitest";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { scanHiddenSkills, scanSkillsDir } from "../../../../server/backends/scheduler/skill-scan.js";
import { MAX_SKILL_DOC_BYTES } from "../../../../server/backends/skills/skillCatalog.js";

const POSIX = process.platform !== "win32";
// Named by absolute path, not found on PATH; Node has no mkfifo of its own.
const MKFIFO = ["/usr/bin/mkfifo", "/bin/mkfifo"].find((candidate) => existsSync(candidate));
const AS_ROOT = typeof process.getuid === "function" && process.getuid() === 0;
const tempDirs: string[] = [];

function skillsRoot(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "mt-skill-scan-"));
  tempDirs.push(dir);
  return dir;
}

function writeSkill(root: string, slug: string, text = `---\ndescription: ${slug} skill\n---\nbody\n`): void {
  mkdirSync(path.join(root, slug), { recursive: true });
  writeFileSync(path.join(root, slug, "SKILL.md"), text);
}

afterEach(() => {
  tempDirs.splice(0).forEach((dir) => {
    chmodSync(dir, 0o755);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("scanSkillsDir", () => {
  it("answers no skills for a directory that does not exist", async () => {
    expect(await scanSkillsDir(path.join(skillsRoot(), "absent"))).toEqual([]);
  });

  it("reads each skill with a described SKILL.md, sorted, skipping dot entries, unsafe slugs and files", async () => {
    const root = skillsRoot();
    writeSkill(root, "beta");
    writeSkill(root, "alpha");
    writeSkill(root, ".hidden");
    writeSkill(root, "has.dot");
    writeSkill(root, "nodesc", "---\nschedule: interval 1h\n---\n");
    writeSkill(root, "noheader", "just text");
    mkdirSync(path.join(root, "empty"));
    writeFileSync(path.join(root, "loose.md"), "---\ndescription: x\n---\n");
    expect((await scanSkillsDir(root)).map((skill) => [skill.slug, skill.description, skill.skillFile])).toEqual([
      ["alpha", "alpha skill", path.join(root, "alpha", "SKILL.md")],
      ["beta", "beta skill", path.join(root, "beta", "SKILL.md")],
    ]);
  });

  // codex is told to read this path from wherever it runs, so a relative CLAUDE_CONFIG_DIR must not
  // leave it relative.
  it("records an absolute SKILL.md path when the root is given relative to the working directory", async () => {
    const root = skillsRoot();
    writeSkill(root, "alpha");
    const [skill] = await scanSkillsDir(path.relative(process.cwd(), root));
    expect(skill?.skillFile).toBe(path.join(root, "alpha", "SKILL.md"));
  });

  // MulmoClaude reads a large SKILL.md whole and lets it shadow a user skill, so it stays a skill
  // here, read up to the cap.
  it("reads a SKILL.md past the cap by its header, and skips one that is a directory", async () => {
    const root = skillsRoot();
    writeSkill(root, "huge", `---\ndescription: huge\n---\n${"x".repeat(MAX_SKILL_DOC_BYTES)}`);
    mkdirSync(path.join(root, "dir", "SKILL.md"), { recursive: true });
    const found = await scanSkillsDir(root);
    expect(found.map((skill) => [skill.slug, skill.description])).toEqual([["huge", "huge"]]);
    expect(found[0]?.rawSkillMd).toBe("---\ndescription: huge\n---\n");
  });

  it.skipIf(!POSIX)("follows a link to a skill directory, and skips a broken one", async () => {
    const root = skillsRoot();
    const elsewhere = skillsRoot();
    writeSkill(elsewhere, "real");
    symlinkSync(path.join(elsewhere, "real"), path.join(root, "linked"));
    symlinkSync(path.join(elsewhere, "gone"), path.join(root, "broken"));
    expect((await scanSkillsDir(root)).map((skill) => skill.slug)).toEqual(["linked"]);
  });

  it.skipIf(!MKFIFO)("does not wait on a SKILL.md that is a FIFO", async () => {
    const root = skillsRoot();
    mkdirSync(path.join(root, "pipe"));
    execFileSync(MKFIFO ?? "", [path.join(root, "pipe", "SKILL.md")]);
    writeSkill(root, "ok");
    expect((await scanSkillsDir(root)).map((skill) => skill.slug)).toEqual(["ok"]);
  });

  it("keeps the name of a SKILL.md whose frontmatter is still open at the cap, with nothing to schedule", async () => {
    const root = skillsRoot();
    writeSkill(root, "cut", `---\ndescription: cut\n# ${"x".repeat(MAX_SKILL_DOC_BYTES)}\n---\nbody\n`);
    writeSkill(root, "plain", `no header ${"x".repeat(MAX_SKILL_DOC_BYTES)}`);
    expect(await scanSkillsDir(root)).toEqual([{ slug: "cut", description: "", rawSkillMd: "", skillFile: path.join(root, "cut", "SKILL.md") }]);
  });

  // The cut lands right after the `---` of a `---flag:` key: that is not a closing fence, and
  // reading it as one would schedule, as claude, a skill whose full header says codex.
  it("does not take a `---` the cap cut from a longer line for the closing fence", async () => {
    const root = skillsRoot();
    const lead = "---\ndescription: split\nschedule: interval 1h\n# ";
    const pad = "x".repeat(MAX_SKILL_DOC_BYTES - lead.length - "\n---".length);
    writeSkill(root, "split", `${lead}${pad}\n---flag: true\nagent: codex\n---\nbody\n`);
    expect(await scanSkillsDir(root)).toEqual([{ slug: "split", description: "", rawSkillMd: "", skillFile: path.join(root, "split", "SKILL.md") }]);
  });

  it("reads a header closed within the cap as the whole file, description required", async () => {
    const root = skillsRoot();
    const body = "x".repeat(MAX_SKILL_DOC_BYTES);
    writeSkill(root, "closed", `---\ndescription: closed\nschedule: interval 1h\n---\n${body}`);
    writeSkill(root, "titled", `---\ntitle: no description\n---\n${body}`);
    expect(await scanSkillsDir(root)).toEqual([
      {
        slug: "closed",
        description: "closed",
        rawSkillMd: "---\ndescription: closed\nschedule: interval 1h\n---\n",
        skillFile: path.join(root, "closed", "SKILL.md"),
      },
    ]);
  });

  it.skipIf(!POSIX || AS_ROOT)("throws, rather than answering none, when the directory cannot be read", async () => {
    const root = skillsRoot();
    writeSkill(root, "kept");
    chmodSync(root, 0o000);
    await expect(scanSkillsDir(root)).rejects.toThrow();
  });

  it.skipIf(!POSIX || AS_ROOT)("throws when a SKILL.md cannot be read", async () => {
    const root = skillsRoot();
    writeSkill(root, "locked");
    chmodSync(path.join(root, "locked", "SKILL.md"), 0o000);
    await expect(scanSkillsDir(root)).rejects.toThrow();
  });
});

describe("scanHiddenSkills", () => {
  function layout() {
    const home = skillsRoot();
    const project = skillsRoot();
    mkdirSync(path.join(home, ".claude", "skills"), { recursive: true });
    mkdirSync(path.join(project, ".claude"), { recursive: true });
    return { userSkillsDir: path.join(home, ".claude", "skills"), userSettings: path.join(home, ".claude", "settings.json"), project };
  }
  const projectSettings = (project: string, name: string): string => path.join(project, ".claude", name);
  const overrides = (map: Record<string, string>): string => JSON.stringify({ skillOverrides: map });

  it("is the skills switched off in the user's or the project's settings, the later scope winning", async () => {
    const { userSkillsDir, userSettings, project } = layout();
    writeFileSync(userSettings, overrides({ a: "off", b: "off" }));
    writeFileSync(projectSettings(project, "settings.json"), overrides({ c: "off" }));
    writeFileSync(projectSettings(project, "settings.local.json"), overrides({ b: "on" }));
    expect([...(await scanHiddenSkills(project, userSkillsDir))].sort((left, right) => left.localeCompare(right))).toEqual(["a", "c"]);
  });

  it("is none when there are no settings, or they are not JSON", async () => {
    const { userSkillsDir, userSettings, project } = layout();
    expect(await scanHiddenSkills(project, userSkillsDir)).toEqual(new Set());
    writeFileSync(userSettings, "{ not json");
    expect(await scanHiddenSkills(project, userSkillsDir)).toEqual(new Set());
  });

  it("throws on a settings file past the cap, rather than reading it cut short as none", async () => {
    const { userSkillsDir, userSettings, project } = layout();
    writeFileSync(userSettings, JSON.stringify({ skillOverrides: { a: "off" }, pad: "x".repeat(MAX_SKILL_DOC_BYTES) }));
    await expect(scanHiddenSkills(project, userSkillsDir)).rejects.toThrow(/larger than/);
  });

  it("throws when a settings file is not a regular file", async () => {
    const { userSkillsDir, project } = layout();
    mkdirSync(projectSettings(project, "settings.json"));
    await expect(scanHiddenSkills(project, userSkillsDir)).rejects.toThrow(/not a regular file/);
  });

  it.skipIf(!POSIX || AS_ROOT)("throws, rather than reading nothing as off, when a settings file cannot be read", async () => {
    const { userSkillsDir, userSettings, project } = layout();
    writeFileSync(userSettings, overrides({ a: "off" }));
    chmodSync(userSettings, 0o000);
    await expect(scanHiddenSkills(project, userSkillsDir)).rejects.toThrow();
  });
});

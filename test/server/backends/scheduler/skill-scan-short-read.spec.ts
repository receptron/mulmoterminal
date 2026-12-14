// @vitest-environment node
// A read may return fewer bytes than asked without being at the end of the file. The reader must keep
// reading, or a split settings file loses its "off" and a split SKILL.md loses its frontmatter.
import { describe, it, expect, afterEach, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const CHUNK_BYTES = 7;

vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();
  // Every read returns at most CHUNK_BYTES, as a slow pipe or network filesystem may.
  const open: typeof real.open = async (...args) => {
    const handle = await real.open(...args);
    const read = handle.read.bind(handle);
    return Object.assign(handle, {
      read: (buffer: Buffer, offset: number, length: number, position: number) => read(buffer, offset, Math.min(length, CHUNK_BYTES), position),
    });
  };
  return { ...real, open };
});

const { scanHiddenSkills, scanSkillsDir } = await import("../../../../server/backends/scheduler/skill-scan.js");

const tempDirs: string[] = [];
const tempDir = (): string => {
  const dir = mkdtempSync(path.join(tmpdir(), "mt-short-read-"));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => tempDirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

describe("the scheduler's reader under short reads", () => {
  it("reads a whole SKILL.md and a whole settings file", async () => {
    const home = tempDir();
    const project = tempDir();
    const userSkillsDir = path.join(home, ".claude", "skills");
    mkdirSync(path.join(userSkillsDir, "news"), { recursive: true });
    writeFileSync(path.join(userSkillsDir, "news", "SKILL.md"), "---\ndescription: the news\nschedule: daily 09:00\n---\nbody\n");
    writeFileSync(path.join(home, ".claude", "settings.json"), JSON.stringify({ skillOverrides: { quiet: "off" } }));
    const found = await scanSkillsDir(userSkillsDir);
    expect(found.map((skill) => [skill.slug, skill.description])).toEqual([["news", "the news"]]);
    expect(found[0]?.rawSkillMd).toContain("body");
    expect(await scanHiddenSkills(project, userSkillsDir)).toEqual(new Set(["quiet"]));
  });
});

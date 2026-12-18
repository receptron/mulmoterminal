// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, mkdirSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import * as fsPromises from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

// Counts the SKILL.md reads in flight, holding each one open a moment so overlapping reads are seen.
const reads = { inFlight: 0, peak: 0 };
const READ_HOLD_MS = 5;
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof fsPromises>();
  const countedReadFile = async (...args: Parameters<typeof actual.readFile>) => {
    reads.inFlight += 1;
    reads.peak = Math.max(reads.peak, reads.inFlight);
    try {
      await new Promise((resolve) => setTimeout(resolve, READ_HOLD_MS));
      return await actual.readFile(...args);
    } finally {
      reads.inFlight -= 1;
    }
  };
  return { ...actual, readFile: countedReadFile };
});

const { collectSkills, MAX_SKILL_ENTRY_READS } = await import("./skills.js");

const SKILLS_PER_ROOT = 40;
const CONCURRENT_SCANS = 4;

describe("collectSkills concurrency (#4136)", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "collect-skills-concurrency-"));
    Array.from({ length: SKILLS_PER_ROOT }, (_, index) => `skill${index}`).forEach((name) => {
      mkdirSync(path.join(root, name));
      writeFileSync(path.join(root, name, "SKILL.md"), `---\ndescription: ${name}\n---\n`);
    });
    reads.inFlight = 0;
    reads.peak = 0;
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("reads a root's entries at the same time, keeping readdir's order", async () => {
    const answer = await collectSkills(root);
    expect(reads.peak).toBeGreaterThan(1);
    expect(answer.map((skill) => skill.slug)).toEqual(readdirSync(root));
  });

  // The ceiling is shared by every scan in the process: overlapping scans must not multiply it, or a
  // large root or a burst of requests runs out of file descriptors and skills silently vanish.
  it("never has more reads in flight than the shared ceiling, across overlapping scans", async () => {
    const answers = await Promise.all(Array.from({ length: CONCURRENT_SCANS }, () => collectSkills(root)));
    expect(reads.peak).toBeLessThanOrEqual(MAX_SKILL_ENTRY_READS);
    expect(answers.map((answer) => answer.length)).toEqual(Array.from({ length: CONCURRENT_SCANS }, () => SKILLS_PER_ROOT));
  });
});

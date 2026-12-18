// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, mkdirSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import * as fsPromises from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

// Counts the SKILL.md reads in flight, holding each one open a moment so overlapping reads are seen.
// A read under a root named in `held` waits for `release` instead, so a test can fix the order.
const reads = {
  inFlight: 0,
  peak: 0,
  started: [] as string[],
  listed: [] as string[],
  held: null as string | null,
  release: Promise.resolve(),
};
const READ_HOLD_MS = 5;
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof fsPromises>();
  const countedReadFile = async (...args: Parameters<typeof actual.readFile>) => {
    reads.started.push(String(args[0]));
    reads.inFlight += 1;
    reads.peak = Math.max(reads.peak, reads.inFlight);
    try {
      const held = reads.held !== null && String(args[0]).startsWith(reads.held);
      await (held ? reads.release : new Promise((resolve) => setTimeout(resolve, READ_HOLD_MS)));
      return await actual.readFile(...args);
    } finally {
      reads.inFlight -= 1;
    }
  };
  const listedReaddir = async (...args: Parameters<typeof actual.readdir>) => {
    const names = await actual.readdir(...args);
    reads.listed.push(String(args[0]));
    return names;
  };
  return { ...actual, readFile: countedReadFile, readdir: listedReaddir };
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
    reads.started = [];
    reads.listed = [];
    reads.held = null;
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

  // A root queues only up to the ceiling at a time, so a small scan arriving beside a large one is
  // served within about one ceiling's worth of the large root's reads, not after all of them.
  it("does not let a large root's backlog hold up another scan", async () => {
    const LARGE_ROOT_SKILLS = 120;
    const large = mkdtempSync(path.join(tmpdir(), "collect-skills-large-"));
    const small = mkdtempSync(path.join(tmpdir(), "collect-skills-small-"));
    try {
      Array.from({ length: LARGE_ROOT_SKILLS }, (_, index) => `big${index}`).forEach((name) => {
        mkdirSync(path.join(large, name));
        writeFileSync(path.join(large, name, "SKILL.md"), `---\ndescription: ${name}\n---\n`);
      });
      mkdirSync(path.join(small, "only"));
      writeFileSync(path.join(small, "only", "SKILL.md"), "---\ndescription: only\n---\n");
      // The large root's reads are held until the small root has been listed, so the small scan
      // queues while the large one still has entries waiting: the order the test is about.
      let releaseLarge = (): void => {};
      reads.held = large;
      reads.release = new Promise<void>((resolve) => (releaseLarge = resolve));
      const largeScan = collectSkills(large);
      await vi.waitFor(() => expect(reads.started.length).toBeGreaterThan(0));
      const smallScan = collectSkills(small);
      await vi.waitFor(() => expect(reads.listed).toContain(small));
      await new Promise((resolve) => setImmediate(resolve));
      releaseLarge();
      await Promise.all([largeScan, smallScan]);
      const readsBeforeSmall = reads.started.findIndex((file) => file.startsWith(small));
      expect(readsBeforeSmall).toBeGreaterThanOrEqual(0);
      expect(readsBeforeSmall).toBeLessThanOrEqual(2 * MAX_SKILL_ENTRY_READS);
    } finally {
      rmSync(large, { recursive: true, force: true });
      rmSync(small, { recursive: true, force: true });
    }
  });
});

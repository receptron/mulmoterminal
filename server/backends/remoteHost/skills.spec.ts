// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { SLUG_RE } from "../../agents/codex/codex-skills.js";
import { applySkillFilter, collectSkills, discoverSkillNames, discoverSkills, parseSkillDescription } from "./skills.js";

// Write `<root>/.claude/skills/<name>/SKILL.md` with the given contents.
const writeSkill = (root: string, name: string, contents: string): void => {
  const dir = path.join(root, ".claude", "skills", name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "SKILL.md"), contents);
};

// Like writeSkill, but for names that are INTENTIONALLY unsafe: some (a `"`) are
// illegal on Windows, where the OS rejects the mkdir. That failure is the same end
// state the test asserts — the name never becomes a discoverable skill — so swallow it.
const tryWriteUnsafeSkill = (root: string, name: string, contents: string): void => {
  try {
    writeSkill(root, name, contents);
  } catch {
    /* OS refused the unsafe name; discovery would have dropped it anyway */
  }
};

const SKILL_MD = "---\ndescription: does a thing\n---\n\nbody";

describe("discoverSkillNames", () => {
  let userHome: string; // stands in for ~ (its .claude/skills is the user root)
  let ws: string;

  beforeEach(() => {
    userHome = mkdtempSync(path.join(tmpdir(), "mt-skills-user-"));
    ws = mkdtempSync(path.join(tmpdir(), "mt-skills-ws-"));
  });
  afterEach(() => {
    rmSync(userHome, { recursive: true, force: true });
    rmSync(ws, { recursive: true, force: true });
  });

  const userDir = () => path.join(userHome, ".claude", "skills");

  it("returns skill ids from both user and project scopes, sorted", async () => {
    writeSkill(userHome, "zed", SKILL_MD);
    writeSkill(userHome, "alpha", SKILL_MD);
    writeSkill(ws, "mid", SKILL_MD);
    expect(await discoverSkillNames({ workspaceRoot: ws, userDir: userDir() })).toEqual(["alpha", "mid", "zed"]);
  });

  it("dedupes a name present in both scopes (project shadows user)", async () => {
    writeSkill(userHome, "shared", SKILL_MD);
    writeSkill(ws, "shared", SKILL_MD);
    writeSkill(ws, "only", SKILL_MD);
    expect(await discoverSkillNames({ workspaceRoot: ws, userDir: userDir() })).toEqual(["only", "shared"]);
  });

  it("skips dirs whose SKILL.md lacks frontmatter or a description", async () => {
    writeSkill(ws, "no-frontmatter", "# just a heading\n\nbody");
    writeSkill(ws, "no-description", "---\nroleId: general\n---\n\nbody");
    writeSkill(ws, "unterminated", "---\ndescription: x\n\nbody");
    writeSkill(ws, "good", SKILL_MD);
    expect(await discoverSkillNames({ workspaceRoot: ws, userDir: userDir() })).toEqual(["good"]);
  });

  it("skips non-directory and SKILL.md-less entries, and hidden entries", async () => {
    const skillsRoot = path.join(ws, ".claude", "skills");
    mkdirSync(skillsRoot, { recursive: true });
    writeFileSync(path.join(skillsRoot, "loose-file.md"), "not a dir");
    mkdirSync(path.join(skillsRoot, "empty-dir"));
    mkdirSync(path.join(skillsRoot, ".hidden"));
    writeFileSync(path.join(skillsRoot, ".hidden", "SKILL.md"), SKILL_MD);
    writeSkill(ws, "real", SKILL_MD);
    expect(await discoverSkillNames({ workspaceRoot: ws, userDir: userDir() })).toEqual(["real"]);
  });

  it("follows a symlinked skill directory", async () => {
    const target = mkdtempSync(path.join(tmpdir(), "mt-skills-ext-"));
    writeFileSync(path.join(target, "SKILL.md"), SKILL_MD);
    const skillsRoot = path.join(ws, ".claude", "skills");
    mkdirSync(skillsRoot, { recursive: true });
    symlinkSync(target, path.join(skillsRoot, "linked"));
    try {
      expect(await discoverSkillNames({ workspaceRoot: ws, userDir: userDir() })).toEqual(["linked"]);
    } finally {
      rmSync(target, { recursive: true, force: true });
    }
  });

  it("returns an empty list when neither root exists", async () => {
    expect(await discoverSkillNames({ workspaceRoot: ws, userDir: userDir() })).toEqual([]);
  });
});

describe("discoverSkills", () => {
  let userHome: string;
  let ws: string;

  beforeEach(() => {
    userHome = mkdtempSync(path.join(tmpdir(), "mt-skills-user-"));
    ws = mkdtempSync(path.join(tmpdir(), "mt-skills-ws-"));
  });
  afterEach(() => {
    rmSync(userHome, { recursive: true, force: true });
    rmSync(ws, { recursive: true, force: true });
  });

  const userDir = () => path.join(userHome, ".claude", "skills");

  it("lists working-dir (project) skills first, then user skills (alpha within each)", async () => {
    writeSkill(userHome, "alpha", "---\ndescription: a user skill\n---\n\nbody");
    writeSkill(userHome, "beta", "---\ndescription: another user skill\n---\n\nbody");
    writeSkill(ws, "zed", "---\ndescription: a project skill\n---\n\nbody");
    writeSkill(ws, "mid", "---\ndescription: another project skill\n---\n\nbody");
    // project (mid, zed) lead — alpha-ordered within — then user (alpha, beta), even
    // though a global alpha sort would interleave them.
    expect((await discoverSkills({ workspaceRoot: ws, userDir: userDir() })).map((s) => s.slug)).toEqual(["mid", "zed", "alpha", "beta"]);
  });

  it("strips surrounding quotes from a quoted description", async () => {
    writeSkill(ws, "quoted", '---\ndescription: "quoted, with a comma"\n---\n\nbody');
    expect(await discoverSkills({ workspaceRoot: ws, userDir: userDir() })).toEqual([{ slug: "quoted", description: "quoted, with a comma" }]);
  });

  it("lets a project skill's description shadow the user one of the same slug", async () => {
    writeSkill(userHome, "shared", "---\ndescription: user version\n---\n\nbody");
    writeSkill(ws, "shared", "---\ndescription: project version\n---\n\nbody");
    expect(await discoverSkills({ workspaceRoot: ws, userDir: userDir() })).toEqual([{ slug: "shared", description: "project version" }]);
  });

  it("skips dirs whose SKILL.md lacks frontmatter or a description", async () => {
    writeSkill(ws, "no-frontmatter", "# just a heading\n\nbody");
    writeSkill(ws, "unterminated", "---\ndescription: x\n\nbody");
    writeSkill(ws, "good", SKILL_MD);
    expect(await discoverSkills({ workspaceRoot: ws, userDir: userDir() })).toEqual([{ slug: "good", description: "does a thing" }]);
  });

  // A malformed slug is typed verbatim into the session as /<slug>, so a name with
  // whitespace/quotes (e.g. from an untrusted repo's .claude/skills) must never be
  // discovered — even with valid frontmatter.
  it("rejects dir names that aren't safe slugs (whitespace/quotes/leading dash)", async () => {
    tryWriteUnsafeSkill(ws, "bad name", SKILL_MD); // space
    tryWriteUnsafeSkill(ws, 'q"uote', SKILL_MD); // quote — illegal on Windows
    tryWriteUnsafeSkill(ws, "-lead", SKILL_MD); // non-alnum start
    writeSkill(ws, "safe-slug_1", SKILL_MD); // the only valid one
    expect((await discoverSkills({ workspaceRoot: ws, userDir: userDir() })).map((s) => s.slug)).toEqual(["safe-slug_1"]);
  });
});

describe("applySkillFilter", () => {
  const skills = [
    { slug: "commit", description: "c" },
    { slug: "review", description: "r" },
    { slug: "deploy", description: "d" },
  ];

  it("returns the skills unchanged when the filter is null (no config → show all)", () => {
    expect(applySkillFilter(skills, null)).toBe(skills);
  });

  it("keeps only the listed slugs, in the filter's order", () => {
    expect(applySkillFilter(skills, ["review", "commit"]).map((s) => s.slug)).toEqual(["review", "commit"]);
  });

  it("drops a filter slug that isn't discovered", () => {
    expect(applySkillFilter(skills, ["review", "ghost", "commit"]).map((s) => s.slug)).toEqual(["review", "commit"]);
  });

  it("yields an empty list when the filter matches nothing", () => {
    expect(applySkillFilter(skills, ["nope"])).toEqual([]);
  });
});

// A skill claude's `skillOverrides` turns `"off"` cannot be run: picking it types its name into
// the cell, and claude answers with the skillOverrides error. Listing it offers a button that
// always fails (#1698). The precedence between the settings scopes is pinned in
// skillOverrides.spec.ts; what these pin is that discovery consults it at all — for the menu
// (`discoverSkills`) and for the ids advertised to Remote Control (`discoverSkillNames`).
describe("skills turned off in claude's settings", () => {
  let userHome: string;
  let ws: string;

  beforeEach(() => {
    userHome = mkdtempSync(path.join(tmpdir(), "mt-skills-user-"));
    ws = mkdtempSync(path.join(tmpdir(), "mt-skills-ws-"));
  });
  afterEach(() => {
    rmSync(userHome, { recursive: true, force: true });
    rmSync(ws, { recursive: true, force: true });
  });

  const userDir = () => path.join(userHome, ".claude", "skills");
  const writeUserSettings = (contents: unknown): void => {
    mkdirSync(path.join(userHome, ".claude"), { recursive: true });
    writeFileSync(path.join(userHome, ".claude", "settings.json"), JSON.stringify(contents));
  };

  it("leaves an off user skill out of the menu", async () => {
    writeSkill(userHome, "kept", SKILL_MD);
    writeSkill(userHome, "gone", SKILL_MD);
    writeUserSettings({ skillOverrides: { gone: "off" } });
    expect((await discoverSkills({ workspaceRoot: ws, userDir: userDir() })).map((s) => s.slug)).toEqual(["kept"]);
  });

  it("leaves an off project skill out too", async () => {
    writeSkill(ws, "gone", SKILL_MD);
    writeUserSettings({ skillOverrides: { gone: "off" } });
    expect(await discoverSkills({ workspaceRoot: ws, userDir: userDir() })).toEqual([]);
  });

  it("leaves it out of the ids advertised to Remote Control", async () => {
    writeSkill(userHome, "kept", SKILL_MD);
    writeSkill(userHome, "gone", SKILL_MD);
    writeUserSettings({ skillOverrides: { gone: "off" } });
    expect(await discoverSkillNames({ workspaceRoot: ws, userDir: userDir() })).toEqual(["kept"]);
  });

  // The states that are not "off" leave a skill runnable, so removing them would take away
  // working buttons.
  it("keeps a skill in the other three states", async () => {
    writeSkill(userHome, "terse", SKILL_MD);
    writeSkill(userHome, "handsOff", SKILL_MD);
    writeSkill(userHome, "plain", SKILL_MD);
    writeUserSettings({ skillOverrides: { terse: "name-only", handsOff: "user-invocable-only", plain: "on" } });
    expect((await discoverSkillNames({ workspaceRoot: ws, userDir: userDir() })).sort()).toEqual(["handsOff", "plain", "terse"]);
  });
});

// collectSkills reads a root's entries in parallel (#4136). Whatever the entries are, the answer must
// equal reading them one at a time in `readdir` order: the same skills, nothing extra, same order.
describe("collectSkills over generated roots", () => {
  const SEED = 4136;
  const ROOTS = 60;
  const MIN_ENTRIES = 4;
  const MAX_EXTRA_ENTRIES = 16;
  // Floors that hold where links cannot be created (Windows without the privilege), which removes
  // every symlinked skill from the generated roots.
  const MIN_GENERATED_SKILLS = 30;
  const ROOTS_WITH_SEVERAL_SKILLS = 5;
  const NAMES = ["commit", "review", "a-b", "x_1", ".hidden", "has space", "Z9", "ok.v2", "-lead"];
  const BODIES = [
    "---\ndescription: plain\n---\n",
    "\uFEFF---\ndescription: bom\n---\n",
    "---\r\ndescription: crlf\r\n---\r\n",
    '---\ndescription: "quoted"\n---\n',
    "---\nname: x\n---\n",
    "no fence",
    "",
  ];
  const KINDS = ["skill", "emptyDir", "file", "skillMdIsDir", "symlinkDir", "danglingLink"] as const;
  type Kind = (typeof KINDS)[number];
  let base: string;
  beforeEach(() => {
    base = mkdtempSync(path.join(tmpdir(), "collect-skills-"));
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  // mulberry32: 32-bit integer arithmetic throughout, so every small modulus sees well-mixed bits.
  const seededRandom = (seed: number) => {
    let state = seed >>> 0;
    return (bound: number): number => {
      state = (state + 0x6d2b79f5) >>> 0;
      let mixed = Math.imul(state ^ (state >>> 15), state | 1);
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
      return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32) * bound);
    };
  };

  const writeEntry = (root: string, name: string, kind: Kind, body: string): void => {
    const entry = path.join(root, name);
    if (kind === "skill") {
      mkdirSync(entry);
      writeFileSync(path.join(entry, "SKILL.md"), body);
    } else if (kind === "emptyDir") mkdirSync(entry);
    else if (kind === "file") writeFileSync(entry, "not a dir");
    else if (kind === "skillMdIsDir") {
      mkdirSync(entry);
      mkdirSync(path.join(entry, "SKILL.md"));
    } else if (kind === "symlinkDir") {
      const target = path.join(path.dirname(root), `${path.basename(root)}-target-${name}`);
      mkdirSync(target);
      writeFileSync(path.join(target, "SKILL.md"), body);
      symlinkSync(target, entry, "dir");
    } else symlinkSync(path.join(root, "missing"), entry);
  };

  // An unsafe name (a space, a leading dash) may be refused by the OS, and a link may need
  // privileges Windows does not grant: either way the entry never exists, which is a case too.
  const tryWriteEntry = (root: string, name: string, kind: Kind, body: string): void => {
    try {
      writeEntry(root, name, kind, body);
    } catch {
      /* not created */
    }
  };

  const buildRoot = (root: string, random: (bound: number) => number): void => {
    mkdirSync(root);
    Array.from({ length: MIN_ENTRIES + random(MAX_EXTRA_ENTRIES) }, (_, index) => `${NAMES[random(NAMES.length)]}${index}`).forEach((name) => {
      tryWriteEntry(root, name, KINDS[random(KINDS.length)], BODIES[random(BODIES.length)]);
    });
  };

  // The reference: one entry at a time, synchronously, with the same rule; any failure skips the entry.
  const expectedSkill = (root: string, name: string): { slug: string; description: string }[] => {
    try {
      if (!SLUG_RE.test(name) || !statSync(path.join(root, name)).isDirectory()) return [];
      const description = parseSkillDescription(readFileSync(path.join(root, name, "SKILL.md"), "utf-8"));
      return description === null ? [] : [{ slug: name, description }];
    } catch {
      return [];
    }
  };
  const expectedSkills = (root: string) => readdirSync(root).flatMap((name) => expectedSkill(root, name));

  it("covers every kind of entry, and a valid entry beside each bad one survives", async () => {
    const root = path.join(base, "mixed");
    mkdirSync(root);
    KINDS.forEach((kind, index) => tryWriteEntry(root, `${kind.toLowerCase()}${index}`, kind, BODIES[index % BODIES.length]));
    tryWriteEntry(root, "has space", "skill", BODIES[0]);
    tryWriteEntry(root, "quoted", "skill", BODIES[3]);
    const answer = await collectSkills(root);
    expect(answer).toEqual(expectedSkills(root));
    expect(answer.map((skill) => skill.slug)).toEqual(expect.arrayContaining(["skill0", "quoted"]));
    expect(answer.find((skill) => skill.slug === "quoted")?.description).toBe("quoted");
  });

  it(`matches a one-at-a-time read in readdir order (seed ${SEED})`, async () => {
    const random = seededRandom(SEED);
    const roots = Array.from({ length: ROOTS }, (_, index) => path.join(base, `root${index}`));
    roots.forEach((root) => buildRoot(root, random));
    const answers = await Promise.all(roots.map((root) => collectSkills(root)));
    roots.forEach((root, index) => expect(answers[index], `seed ${SEED}, ${path.basename(root)}`).toEqual(expectedSkills(root)));
    // The generator must actually produce skills, or the comparison above is between empty lists.
    expect(answers.flat().length).toBeGreaterThanOrEqual(MIN_GENERATED_SKILLS);
    expect(answers.filter((answer) => answer.length > 1).length).toBeGreaterThanOrEqual(ROOTS_WITH_SEVERAL_SKILLS);
  });
});

// Reads one skills directory for the scheduler. Not the Skill menu's reader (remoteHost/skills.ts),
// which is forgiving on purpose: a menu that drops an unreadable entry loses nothing, while a
// scheduler that reads an error as "no skill" unregisters it. So here only ABSENCE is absence — a
// missing directory, entry or SKILL.md — and any other failure throws, which keeps the current
// registrations (core retains them when a read rejects).
//
// What counts as a skill follows MulmoClaude's discovery: a directory (a link to one is followed)
// whose SKILL.md has a frontmatter header with a description. Narrower in one way: the slug must be
// one `/<slug>` can carry safely (SLUG_RE), since it is typed into a chat unattended.
import { constants as fsConstants } from "node:fs";
import { open, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { hasErrnoCode } from "../../errors.js";
import { SLUG_RE } from "../../agents/codex/codex-skills.js";
import { MAX_SKILL_DOC_BYTES } from "../skills/skillCatalog.js";
import { hiddenSkillsFromSettings } from "../remoteHost/skillOverrides.js";
import { parseFoundSkill, type FoundSkill } from "./skill-schedule-sources.js";

const SKILL_FILE = "SKILL.md";
// A FIFO or device named SKILL.md would block an ordinary open until a writer appears.
const OPEN_FLAGS = fsConstants.O_RDONLY | (fsConstants.O_NONBLOCK ?? 0);

const isMissing = (err: unknown): boolean => hasErrnoCode(err) && (err.code === "ENOENT" || err.code === "ENOTDIR");

/** The skills in `dir`, sorted by slug; empty when `dir` does not exist. Throws on any other failure. */
export async function scanSkillsDir(dir: string): Promise<FoundSkill[]> {
  const entries = await readdir(dir).catch((err: unknown) => {
    if (isMissing(err)) return [];
    throw err;
  });
  const slugs = entries.filter((name) => !name.startsWith(".") && SLUG_RE.test(name)).sort((left, right) => left.localeCompare(right));
  return slugs.reduce<Promise<FoundSkill[]>>(async (previous, slug) => {
    const found = await previous;
    const skill = await readSkill(path.join(dir, slug), slug);
    return skill ? [...found, skill] : found;
  }, Promise.resolve([]));
}

async function readSkill(skillDir: string, slug: string): Promise<FoundSkill | null> {
  if (!(await isDirectory(skillDir))) return null;
  const rawSkillMd = await readBoundedRegularFile(path.join(skillDir, SKILL_FILE)).catch((err: unknown) => {
    if (err instanceof UnfitFileError) return null;
    throw err;
  });
  return rawSkillMd === null ? null : parseFoundSkill(slug, rawSkillMd);
}

const SETTINGS_FILE = "settings.json";
const LOCAL_SETTINGS_FILE = "settings.local.json";

/** The skills claude refuses to run from `projectRoot`: switched `"off"` in the user's or the
 *  project's settings, as the Skill menu reads them. Unlike the menu, a settings file that cannot be
 *  read throws, since reading it as "nothing is off" would run a skill the user switched off. Text
 *  that is not JSON counts as no settings, as the menu counts it. */
export async function scanHiddenSkills(projectRoot: string, userSkillsDir: string): Promise<Set<string>> {
  const files = [
    path.join(path.dirname(userSkillsDir), SETTINGS_FILE),
    ...[SETTINGS_FILE, LOCAL_SETTINGS_FILE].map((name) => path.join(projectRoot, ".claude", name)),
  ];
  const layers = await Promise.all(files.map(readSettingsLayer));
  return hiddenSkillsFromSettings(layers);
}

async function readSettingsLayer(file: string): Promise<unknown> {
  const text = await readBoundedRegularFile(file);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory();
  } catch (err) {
    if (isMissing(err)) return false;
    throw err;
  }
}

class UnfitFileError extends Error {}

/** The file's text, or null when it is missing. Throws UnfitFileError when it is not a regular file
 *  or is larger than a SKILL.md may be, checked on the open handle so what is checked is what is read. */
async function readBoundedRegularFile(file: string): Promise<string | null> {
  const handle = await open(file, OPEN_FLAGS).catch((err: unknown) => {
    if (isMissing(err)) return null;
    throw err;
  });
  if (handle === null) return null;
  try {
    if (!(await handle.stat()).isFile()) throw new UnfitFileError(`not a regular file: ${file}`);
    const buffer = Buffer.alloc(MAX_SKILL_DOC_BYTES + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > MAX_SKILL_DOC_BYTES) throw new UnfitFileError(`larger than ${MAX_SKILL_DOC_BYTES} bytes: ${file}`);
    return buffer.subarray(0, bytesRead).toString("utf-8");
  } finally {
    await handle.close();
  }
}

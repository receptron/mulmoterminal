// Turning a directory's GUI tool group on and off, through Claude Code's OWN per-folder MCP
// config rather than a MulmoTerminal setting.
//
// MulmoTerminal deliberately stores nothing about this: `claude mcp add -s local` writes the
// registration into ~/.claude.json keyed by the directory, which is already the mechanism for
// "this folder gets that MCP server" — a second registry here would be one more place to look,
// with no approval gate and no `claude mcp list` to see it in.
//
// `local` scope, not `project`: it lands in the user's own file rather than a `.mcp.json`
// committed to their repo, so enabling a tool group for yourself never shows up in a diff.
//
// The url is a TEMPLATE, not a resolved address. Claude Code expands `${VAR}` in an MCP url at
// connect time, and the two moving parts (our port, the session id) are only known per spawn —
// they are set on each session's environment (see session/spawn/setup/mcp-config.ts guiMcpEnv).
import { isMissingFileError, readRegularFileText } from "../../files/read-regular-file.js";
import { realpathSync } from "node:fs";
import { lstat, stat } from "node:fs/promises";
import type { Stats } from "node:fs";
import { hasErrnoCode } from "../../errors.js";
import path from "node:path";
import { spawnCaptureAsync } from "./spawnCapture.js";
import { claudeUserConfigFile } from "../../session/project-dir.js";
import { TOOL_GROUPS, toolGroupServerId, type ToolGroup } from "../../../common/toolGroups.js";
import { isRecord } from "../../../common/isRecord.js";

export const guiMcpUrlTemplate = (group: ToolGroup): string => `http://127.0.0.1:\${MULMOTERMINAL_PORT}/api/mcp/${group}/\${MULMOTERMINAL_SESSION_ID}`;

export interface GuiMcpRegistration {
  ok: boolean;
  /** stdout+stderr from the CLI, so a failure can be shown rather than guessed at. */
  message: string;
}

// `cwd` is what makes it per-folder: local scope is keyed by the directory the CLI runs in.
async function claudeMcp(bin: string, cwd: string, args: string[]): Promise<GuiMcpRegistration> {
  // Both streams: the CLI explains a refusal on stderr, and "it failed" with an empty message
  // is the one thing this route must never answer.
  const { status, stdout, stderr } = await spawnCaptureAsync(bin, ["mcp", ...args], { cwd });
  return { ok: status === 0, message: [stdout, stderr].filter(Boolean).join("\n").trim() };
}

export async function registerGuiMcpGroup(bin: string, cwd: string, group: ToolGroup): Promise<GuiMcpRegistration> {
  const id = toolGroupServerId(group);
  // Remove first so re-enabling repairs a registration written against an older url (the
  // template changes only when the route does, but a user may also have edited it). `remove`
  // failing means it was not there, which is the normal case — its status is deliberately
  // ignored rather than reported as the operation's.
  await claudeMcp(bin, cwd, ["remove", id, "-s", "local"]);
  return claudeMcp(bin, cwd, ["add", "-s", "local", "--transport", "http", id, guiMcpUrlTemplate(group)]);
}

export function unregisterGuiMcpGroup(bin: string, cwd: string, group: ToolGroup): Promise<GuiMcpRegistration> {
  return claudeMcp(bin, cwd, ["remove", toolGroupServerId(group), "-s", "local"]);
}

const entryAt = (p: string): Promise<Stats | null | "blocked"> =>
  lstat(p).catch((err: unknown) => {
    if (isMissingFileError(err)) return null;
    if (hasErrnoCode(err) && err.code === "ENOTDIR") return "blocked";
    throw err;
  });

// The ONE shape read as "not there": no entry at this path or at any missing directory above it, up
// to one that resolves to a directory. Everything else that failed to open — a dangling link (its
// target may be on a volume that is not mounted), a file where a directory should be (Windows says
// ENOENT for that, not ENOTDIR) — is not evidence of absence, so it is not listed case by case.
// Not caught: a volume unmounted from a plain mount-point directory, which no lstat can tell apart.
export async function absentUnderADirectory(p: string): Promise<boolean> {
  if ((await entryAt(p)) !== null) return false;
  const parent = path.dirname(p);
  if (parent === p) return false;
  const above = await entryAt(parent);
  if (above === null) return absentUnderADirectory(parent);
  const resolved = await stat(parent).catch(() => null);
  return resolved?.isDirectory() === true;
}

// Absent is "nothing registered here". Anything else that is not a JSON object — unreadable, not a
// regular file (a FIFO would hold the read until a writer came), half-written (Claude Code rewrites
// this file live) — REJECTS: a caller rewriting a directory's shared config from the answer would
// otherwise remove the entries of every group it could not see.
async function readJsonObject(file: string): Promise<Record<string, unknown> | null> {
  let text: string;
  try {
    text = await readRegularFileText(file);
  } catch (err) {
    if (!isMissingFileError(err)) throw err;
    if (await absentUnderADirectory(file)) return null;
    throw new Error(`neither readable nor absent: ${file}`, { cause: err });
  }
  // Not the parser's own message: it quotes the text, and this file can hold the user's secrets.
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`not valid JSON: ${file}`);
  }
  if (!isRecord(parsed)) throw new Error(`not a JSON object: ${file}`);
  return parsed;
}

const ownProp = (obj: unknown, key: string): unknown => (isRecord(obj) && Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined);

// A map the file may leave out, but must not spell as anything else: a `"mcpServers": []` says
// nothing about what is registered, and reading it as "none" would remove our entries downstream.
function optionalMap(value: unknown, what: string): Record<string, unknown> | undefined {
  if (value === undefined || isRecord(value)) return value;
  throw new Error(`${what} is not a JSON object`);
}

// The servers a scope holds. Every scope spells them the same way — `{ mcpServers: { <id>: … } }`
// — a per-directory entry under `projects` included. Read with Object.keys on an own-property check
// rather than indexed lookups, so a key like `constructor` in the user's file cannot resolve through
// Object.prototype (same reason common/toolGroups.ts uses a Map).
const scopeServerIds = (scope: unknown, what: string): string[] => {
  const servers = optionalMap(ownProp(optionalMap(scope, what), "mcpServers"), `${what}.mcpServers`);
  return servers ? Object.keys(servers) : [];
};

// Every `.mcp.json` a session started in these directories would pick up.
//
// Project scope is NOT `<cwd>/.mcp.json` alone: Claude Code walks UP from its working directory
// and takes every one it finds on the way. Measured against the real CLI — a file two levels up
// is listed, one ABOVE the enclosing git root is listed (so this is a directory walk, not a repo
// lookup), and a nearer file does not shadow a farther one, they merge. A cell launched in
// `/repo/packages/app` therefore receives what `/repo/.mcp.json` registers, and reading only the
// leaf reported the Canvas switch as off on a directory that has it.
//
// Both spellings of the directory, for the symlink reason above: Claude walks from its resolved
// cwd, whose ancestors can differ from the lexical ones. Deduped, so the usual case (they are the
// same path) reads each file once.
function projectMcpFiles(...dirs: readonly string[]): string[] {
  const files = new Set<string>();
  for (const dir of dirs) {
    for (let current = dir, parent = path.dirname(current); ; current = parent, parent = path.dirname(current)) {
      files.add(path.join(current, ".mcp.json"));
      if (parent === current) break; // reached the filesystem root
    }
  }
  return [...files];
}

// Which groups this directory has registered. Read from Claude Code's config FILES, not from
// `claude mcp list`: that command health-checks every registered server before it prints, which
// costs seconds of network round-trips (more when one of the user's servers is down) — and the
// launcher runs this every time it opens, so the Canvas switch appeared late and moved the rows
// under it. The files are the same source `claude mcp list` reads, minus the probing, so the
// answer still follows a registration the user made with the CLI behind our back.
//
// All three scopes, because that is what the CLI shows and what the session will actually get:
// local (ours, keyed by directory), project (every `.mcp.json` up the tree), user (global).
/** The directory's resolved spelling, or its own when it is gone. Any other failure throws: the
 *  resolved spelling is a key a registration may be filed under, and skipping it would answer with
 *  less than the directory has. */
export const realpathOr = (p: string, resolve: (path: string) => string = realpathSync.native): string => {
  try {
    return resolve(p);
  } catch (err) {
    if (isMissingFileError(err)) return p;
    throw err;
  }
};

/** Rejects when a config file could not be read — see readJsonObject. A caller that only DISPLAYS the
 *  answer may read that as none; one that rewrites a shared file from it must not
 *  (`groupsForDirectoryConfig`). */
export async function registeredGuiMcpGroups(cwd: string, groups: readonly ToolGroup[]): Promise<ToolGroup[]> {
  // Claude Code keys local scope by its OWN process.cwd(), which the OS resolves symlinks in,
  // while the path we are asked about is canonicalized only lexically (see existingWorkspace).
  // Both spellings are looked up so a directory reached through a symlink still matches.
  // realpathSync.NATIVE: fs/promises has no native variant, and on Windows the JS implementation
  // leaves an 8.3 short component alone (C:\Users\RUNNER~1) where the native one expands it
  // (…\runneradmin). Comparing the two spellings never matches. One stat on a path already in
  // the page cache — the async form bought nothing here. Same call as git/worktrees.ts.
  const real = realpathOr(cwd);
  const projectFiles = projectMcpFiles(cwd, real);
  const userConfigFile = claudeUserConfigFile();
  const [config, ...projects] = await Promise.all([userConfigFile, ...projectFiles].map(readJsonObject));
  const perDir = optionalMap(ownProp(config, "projects"), `${userConfigFile}'s projects`);
  const ids = new Set([
    ...scopeServerIds(config ?? undefined, userConfigFile),
    ...scopeServerIds(ownProp(perDir, cwd), `${userConfigFile}'s entry for ${cwd}`),
    ...(real === cwd ? [] : scopeServerIds(ownProp(perDir, real), `${userConfigFile}'s entry for ${real}`)),
    ...projects.flatMap((project, i) => scopeServerIds(project ?? undefined, projectFiles[i] ?? ".mcp.json")),
  ]);
  return groups.filter((group) => ids.has(toolGroupServerId(group)));
}

/** The groups for a spawn that rewrites a directory's shared agent config, or `null` when they could
 *  not be read: the caller then leaves that file as it is rather than rewrite it from a guess. */
export const groupsForDirectoryConfig = (cwd: string): Promise<ToolGroup[] | null> =>
  registeredGuiMcpGroups(cwd, TOOL_GROUPS).catch((err: unknown) => {
    console.warn(
      `[gui-mcp] could not read the tool groups registered for ${cwd}; leaving its agent config as it is: ${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  });

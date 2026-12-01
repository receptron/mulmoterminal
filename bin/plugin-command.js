// `mulmoterminal plugin add / remove / list` (#3642): what the arguments ask for, and what is printed.
// Nothing here touches the disk or the network; bin/plugin.js does, through @mulmoclaude/core.
import path from "node:path";

export const PLUGIN_USAGE = [
  "Usage: mulmoterminal plugin <command> [--cwd <dir>]",
  "",
  "  add <npm name[@version|@tag]> | github:<owner>/<repo>[#tag] | <path>.tgz  [--yes]",
  "            Download a plugin (or read a package file), check it, and add it to the",
  "            workspace's plugins/plugins.json. A .tgz path is read from where you run this;",
  "            for a plugin folder, run `npm pack` in it first and add the .tgz it makes.",
  "            Shows what it is about to install and asks first; --yes skips the question.",
  "  remove <npm name>",
  "            Take a plugin out of the ledger. Its files and data are left where they are.",
  "  list      Show the plugins in the ledger.",
  "",
  "  --cwd     The workspace (default: CLAUDE_CWD, then the current directory) — the same rule",
  "            the server is started with, so this edits the ledger that server reads.",
  "",
  "  GITHUB_TOKEN, when set, is sent to GitHub's API: a private repository needs it.",
  "",
  "A plugin's code does not run here. A running MulmoTerminal loads the change a moment later, for",
  "cells started from then on (otherwise at its next start). MulmoClaude reads the same ledger.",
].join("\n");

const POSITIONALS_FOR = new Map([
  ["add", 1],
  ["remove", 1],
  ["list", 0],
]);

const WHAT_IT_TAKES = new Map([
  ["add", "source"],
  ["remove", "name"],
]);

function arityError(action, expected) {
  if (expected === 0) return `plugin ${action} takes no arguments`;
  return `plugin ${action} needs exactly one ${WHAT_IT_TAKES.get(action)}`;
}

/** The words after `--cwd` and its value, and after `--yes`: what the command is about. */
function positionalsOf(rest) {
  const cwdAt = rest.indexOf("--cwd");
  const cwdIndexes = cwdAt === -1 ? [] : [cwdAt, cwdAt + 1];
  return rest.filter((arg, index) => !cwdIndexes.includes(index) && arg !== "--yes");
}

export function parsePluginArgs(args) {
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) return { help: true };
  const [action, ...rest] = args;
  const expected = POSITIONALS_FOR.get(action);
  if (expected === undefined) return { error: `Unknown plugin command: ${action}` };
  const positionals = positionalsOf(rest);
  const flag = positionals.find((arg) => arg.startsWith("-"));
  if (flag !== undefined) return { error: `Unknown option for plugin ${action}: ${flag}` };
  const yes = rest.includes("--yes");
  if (yes && action !== "add") return { error: `--yes is only for plugin add` };
  if (positionals.length !== expected) return { error: arityError(action, expected) };
  return { action, target: positionals[0] ?? null, yes };
}

const FILE_PREFIX = "file:";
// Any case, as Settings refuses it in any case; core is handed the lower-case form.
const FILE_PREFIX_ANY_CASE = /^file:/i;
const GITHUB_PREFIX = "github:";
const PACKAGE_FILE_SUFFIX = ".tgz";
// What only a path can start with: an npm name never does.
const PATH_START = /^(?:\.{1,2}(?:[\\/]|$)|[\\/]|[A-Za-z]:[\\/])/;

/**
 * What `plugin add` hands core for its argument (#3721), as `{ source }` or `{ error }`.
 * - `file:<path>` (any case) and anything that starts like a path become `file:<absolute path>`,
 *   resolved against the folder the command runs in, because core takes only absolute paths.
 * - A bare name ending in `.tgz` is a file only when that file exists here: npm allows a package named
 *   `foo.tgz`, so with no such file it is passed on as an npm name.
 * - `github:` and npm names are passed on as typed, whatever they end in.
 * - A folder is refused with what to do instead: core never packs one, since packing runs its
 *   lifecycle scripts.
 * `kindOf(abs)` answers "file", "directory", "other" or "none", and never throws.
 */
export function installSourceFor(target, cwd, kindOf) {
  const explicit = FILE_PREFIX_ANY_CASE.test(target);
  if (!explicit && target.startsWith(GITHUB_PREFIX)) return { source: target };
  const named = explicit ? target.slice(FILE_PREFIX.length) : target;
  const absolute = path.resolve(cwd, named);
  const kind = kindOf(absolute);
  const isFile = explicit || PATH_START.test(named) || (named.endsWith(PACKAGE_FILE_SUFFIX) && kind === "file");
  if (!isFile) return { source: target };
  if (kind === "directory") return { error: `${absolute} is a folder: run \`npm pack\` in it, then add the .tgz it makes` };
  return { source: `${FILE_PREFIX}${absolute}` };
}

/** What is shown before the question. Says the code is not run, since that is what a reader fears. */
export function planLines(plan) {
  const lines = [`About to install ${plan.name}@${plan.version}`, `  from ${plan.source}`];
  if (plan.replaces) {
    const from = plan.replaces.source ? ` (${plan.replaces.source})` : "";
    lines.push(`  replacing the installed ${plan.replaces.version}${from}`);
  }
  lines.push("  Its code is not run now; MulmoTerminal runs it when it loads the plugin, a moment after this if it is running.");
  return lines;
}

// A running server reads the ledger again on its own and tells Claude Code over MCP (#3714); what does
// not follow yet is another agent that was already running, and a page already open.
export const RESTART_LINE =
  "A running MulmoTerminal picks this up in a moment; cells started after that get the change, and a Claude Code agent already running is told. Reload the page to draw a new plugin's results; another agent already running sees the change once restarted.";

export function installResultLines(result) {
  if (result.status === "failed") return [`Not installed: ${result.error}`];
  if (result.status === "cancelled") return ["Not installed."];
  const replaced = result.replaced ? ` (was ${result.replaced.version})` : "";
  return [`Installed ${result.entry.name}@${result.entry.version}${replaced}.`, RESTART_LINE];
}

export function removeResultLines(result, name) {
  if (result.status === "failed") return [`Not removed: ${result.error}`];
  if (result.status === "not-installed") return [`${name} is not in the ledger.`];
  return [`Removed ${name} from the ledger. Its package file and data are left in place.`, RESTART_LINE];
}

export function listLines(entries) {
  if (entries.length === 0) return ["No plugins installed."];
  return entries.map((entry) => `${entry.name}@${entry.version}  ${entry.source ?? "(source not recorded)"}  installed ${entry.installedAt}`);
}

/** The exit status for each outcome: only a finished change, or a list, is success. */
export const exitCodeFor = (status) => (status === "installed" || status === "removed" || status === "listed" ? 0 : 1);

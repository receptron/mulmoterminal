// `mulmoterminal plugin …` (#3642): the I/O around bin/plugin-command.js. Installing itself is
// @mulmoclaude/core's, so MulmoClaude and MulmoTerminal write the shared ledger the same way.
import { existsSync, statSync } from "node:fs";
import { installRuntimePlugin, parseLedger, readLedgerForWrite, uninstallRuntimePlugin } from "@mulmoclaude/core/runtime-plugins";
import { chooseCwd, resolveWorkspace } from "./cli-args.js";
import { githubTokenFrom, privateRepositoryHint } from "./github-token.js";
import { exitCodeFor, installResultLines, installSourceFor, listLines, parsePluginArgs, planLines, PLUGIN_USAGE, removeResultLines } from "./plugin-command.js";
import { pluginPathsFor } from "./plugin-paths.js";
import { askYesNo } from "./prompt-yes-no.js";

// What is at `abs`, for deciding whether an argument names a package file. Never throws: a path that
// cannot be read is "none", and core then says why when it tries to read it.
export function pathKind(abs) {
  try {
    const info = statSync(abs);
    if (info.isDirectory()) return "directory";
    return info.isFile() ? "file" : "other";
  } catch {
    return "none";
  }
}

const defaultEffects = () => ({
  fetch: globalThis.fetch,
  ask: (question) => askYesNo(question),
  isTTY: Boolean(process.stdin.isTTY),
  env: process.env,
  cwd: process.cwd(),
  isDirectory: (abs) => existsSync(abs) && statSync(abs).isDirectory(),
  pathKind,
  out: (line) => console.log(line),
  err: (line) => console.error(line),
});

// The question is asked only after the plan is shown; an unanswered one installs nothing.
const confirmWith = (effects, yes) => async (plan) => {
  planLines(plan).forEach(effects.out);
  if (yes) return true;
  return (await effects.ask("Install it? [y/N] ")) === "yes";
};

async function addPlugin(target, yes, paths, effects) {
  // Refused before the download: with no terminal there is nobody to answer, and asking anyway
  // would only wait for the deadline.
  if (!yes && !effects.isTTY) {
    effects.err("No terminal to ask in: pass --yes to install without the question.");
    return 2;
  }
  const chosen = installSourceFor(target, effects.cwd, effects.pathKind);
  if ("error" in chosen) {
    effects.err(chosen.error);
    return 2;
  }
  const githubToken = githubTokenFrom(effects.env);
  const result = await installRuntimePlugin(chosen.source, { paths, fetch: effects.fetch, githubToken, confirm: confirmWith(effects, yes) });
  installResultLines(result).forEach(result.status === "failed" ? effects.err : effects.out);
  const hint = result.status === "failed" ? privateRepositoryHint(chosen.source, result.error, githubToken !== undefined, "in this shell") : null;
  if (hint !== null) effects.err(hint);
  return exitCodeFor(result.status);
}

async function removePlugin(name, paths, effects) {
  const result = await uninstallRuntimePlugin(name, paths);
  removeResultLines(result, name).forEach(result.status === "failed" ? effects.err : effects.out);
  return exitCodeFor(result.status);
}

async function listPlugins(paths, effects) {
  const read = await readLedgerForWrite(paths.ledgerPath);
  if (!read.ok) {
    effects.err(read.error);
    return 1;
  }
  listLines(parseLedger(read.raw)).forEach(effects.out);
  return exitCodeFor("listed");
}

/** Runs the command and resolves its exit status; the caller exits with it. */
export async function runPluginCommand(args, effects = defaultEffects()) {
  const parsed = parsePluginArgs(args);
  if ("help" in parsed) return (effects.out(PLUGIN_USAGE), 0);
  if ("error" in parsed) return (effects.err(parsed.error), effects.err(PLUGIN_USAGE), 2);
  const workspace = resolveWorkspace(chooseCwd(args, effects.env), effects.cwd, effects.isDirectory);
  if ("error" in workspace) return (effects.err(workspace.error), 2);
  const paths = pluginPathsFor(workspace.path);
  effects.out(`Ledger: ${paths.ledgerPath}`);
  if (parsed.action === "add") return addPlugin(parsed.target, parsed.yes, paths, effects);
  if (parsed.action === "remove") return removePlugin(parsed.target, paths, effects);
  return listPlugins(paths, effects);
}

export async function runPlugin(args = []) {
  process.exit(await runPluginCommand(args));
}

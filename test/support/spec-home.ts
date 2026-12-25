// The home folder of one spec file, and what goes with it. All of a run are in one folder, `specHomes`.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import path from "node:path";
import { TERMINAL_AGENTS } from "../../common/sessionAgent.js";
import { agentHomeEnvVar } from "../../server/agents/agent-homes.js";
import { homeScopeSuffix } from "../../server/config/home-scope.js";

const PRIVATE_MODE = 0o700;
const recordsOf = (specHomes: string): string => path.join(specHomes, "drops");
const removeFolder = (dir: string): void => rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });

/** Where a server on `home` keeps the files dropped into it (session-drops.ts). Throws when it cannot be told from the
 *  account's own home: specs would then share the live server's folder and tmux. */
export function dropsOf(home: string): string {
  const suffix = homeScopeSuffix(home, userInfo().homedir);
  if (suffix === "") throw new Error(`${home} is not told apart from the account's own home`);
  return path.join(tmpdir(), `mulmoterminal-drops${suffix}`);
}

/** Made here and never taken over, and recorded once made: only a folder that is recorded is removed. */
export function makeDrops(specHomes: string, home: string): void {
  const drops = dropsOf(home);
  mkdirSync(drops, { mode: PRIVATE_MODE });
  mkdirSync(recordsOf(specHomes), { recursive: true });
  writeFileSync(path.join(recordsOf(specHomes), path.basename(drops)), "");
}

export function makeSpecHome(specHomes: string): string {
  const home = mkdtempSync(path.join(specHomes, "home-"));
  makeDrops(specHomes, home);
  return home;
}

/** Drops the variables that name a folder outside the home: a run started from a cell inherits them. */
export function dropFolderOverrides(env: NodeJS.ProcessEnv): void {
  ["MULMOTERMINAL_HOME", ...TERMINAL_AGENTS.map(agentHomeEnvVar)].forEach((name) => name !== null && Reflect.deleteProperty(env, name));
}

/** One that cannot be removed does not keep the others. */
export function removeSpecHomes(specHomes: string, remove: (dir: string) => void = removeFolder): void {
  const drops = readdirSync(specHomes).includes("drops") ? readdirSync(recordsOf(specHomes)).map((name) => path.join(tmpdir(), name)) : [];
  [...drops, specHomes].forEach((dir) => {
    try {
      remove(dir);
    } catch (err) {
      console.warn(`[spec-homes] could not remove ${dir}: ${String(err)}`);
    }
  });
}

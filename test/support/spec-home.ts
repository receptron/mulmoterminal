// Points the environment of one spec file at folders of its own, inside the folder of the run (spec-homes.ts).
import { mkdirSync, mkdtempSync } from "node:fs";
import path from "node:path";
import { TERMINAL_AGENTS } from "../../common/sessionAgent.js";
import { agentHomeEnvVar } from "../../server/agents/agent-homes.js";

const PATH_OVERRIDES = [
  "MULMOTERMINAL_HOME",
  "CLAUDE_CWD",
  "MULMOCLAUDE_WORKSPACE_PATH",
  "XDG_DATA_HOME",
  "XDG_CONFIG_HOME",
  "PSMUX_DATA_DIR",
  "GIT_CONFIG_GLOBAL",
];

/** Each names a place to use instead of one in the home. A run started from a cell inherits them. */
const FOLDER_OVERRIDES = [...PATH_OVERRIDES, ...TERMINAL_AGENTS.map(agentHomeEnvVar)].filter((name) => name !== null);

/** What `os.homedir()` and `os.tmpdir()` read: the first names on Windows, the others everywhere else. */
const HOME_NAMES = ["USERPROFILE", "HOME"];
const TEMP_NAMES = ["TEMP", "TMP", "TMPDIR"];

/** The temp folder moves too: a server keeps dropped files there, under a name made from its home, and nothing in the real one
 *  is then the run's to remove. */
export function useSpecHome(env: NodeJS.ProcessEnv, runFolder: string): { home: string; temp: string } {
  FOLDER_OVERRIDES.forEach((name) => Reflect.deleteProperty(env, name));
  const home = mkdtempSync(path.join(runFolder, "home-"));
  const temp = path.join(runFolder, "t");
  mkdirSync(temp, { recursive: true });
  HOME_NAMES.forEach((name) => (env[name] = home));
  TEMP_NAMES.forEach((name) => (env[name] = temp));
  return { home, temp };
}

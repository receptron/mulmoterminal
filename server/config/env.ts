// Process-wide settings read from the environment (and, for the port, the command line).
// Their own module because the session registry persists under MULMOTERMINAL_HOME and
// validates ids with SESSION_ID_RE — taking them from index.ts would make the registry
// import its own importer.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parsePort, portFromArgv } from "./port-from-argv.js";
import { agentFromArgv, declaresAgent } from "./agent/agent-from-argv.js";
import { homeScopeSuffix } from "./home-scope.js";
import { launchDirFromArgv } from "./launch-dir-from-argv.js";

// `--port` is the launcher's channel (see port-from-argv.ts for why it is not an env var).
// `PORT` is the DEV channel and must stay: `yarn dev` runs server/index.ts directly, and
// vite.config.ts decides its proxy target from the same variable — the two have to agree.
const ARGV_PORT = portFromArgv(process.argv);

// `--agent` is the launcher's channel for the default agent, for `--port`'s reason: argv is not
// inherited, and a preference in the environment would reach every terminal in every cell (#2082).
// It OVERRIDES `defaultAgent` in config.json for this run and is never written back — a flag is a
// statement about one launch, and persisting it would silently edit the user's file.
export const ARGV_DEFAULT_AGENT = agentFromArgv(process.argv);
if (ARGV_DEFAULT_AGENT === null && declaresAgent(process.argv)) {
  console.warn("[mulmoterminal] ignoring an unusable --agent argument (expected a known agent id)");
}
// Said out loud rather than swallowed: binding a port nobody asked for is the same class of
// surprise this whole change is about, and a hand-run `--port $UNSET_VAR` would otherwise
// diverge from whatever the caller probed or registered, with nothing erring anywhere.
if (ARGV_PORT === null && process.argv.includes("--port")) {
  console.warn("[mulmoterminal] ignoring an unusable --port argument (expected integer 1..65535)");
}
// `PORT` from the environment goes through the SAME validator as `--port`, and for a reason
// beyond consistency: this value is interpolated into shell commands written to disk for an agent
// to run later (hook-settings.ts's curl, copilot-hooks-file.ts's hook file), so an unusable value
// is not a bad bind — it is shell syntax running under the user's own agent. Warned about rather
// than swallowed, the same way an unusable `--port` is (Codex review on #2063).
const ENV_PORT = process.env.PORT === undefined ? null : parsePort(process.env.PORT);
if (ENV_PORT === null && process.env.PORT !== undefined) {
  // Naming the consequence, not just the value: vite.config.ts reads the same variable RAW for its
  // dev proxy target, so from here the two disagree — the server is on the default and the proxy is
  // pointed at whatever the string said.
  console.warn(
    `[mulmoterminal] ignoring an unusable PORT (expected integer 1..65535): ${JSON.stringify(process.env.PORT)} — serving on 34567; a dev proxy reading PORT will not agree`,
  );
}
export const PORT = ARGV_PORT ?? ENV_PORT ?? 34567;

// The interface the HTTP server binds to. LOOPBACK BY DEFAULT — this server has no
// authentication of its own: every /api route, the terminal WebSockets, and the routes that
// spawn a PTY are reachable by anyone who can open a socket to it. Binding every interface
// (Node's default when `listen()` is given no host) put all of that on the local network.
//
// It is also what several guards silently depend on: `isAllowedOrigin` trusts a request with
// no Origin header, on the grounds that such a caller is a local CLI or MCP tool rather than
// a browser. That reasoning only holds while nothing remote can connect at all.
//
// Set MULMOTERMINAL_HOST to widen it deliberately — `0.0.0.0` to accept from anywhere, or a
// specific address. Only on a network you trust, and knowing the above.
//
// Widening the BIND is half of reaching this from another machine; the other half is which
// browser ORIGINS may attach (see infra/http/allowed-origin.ts). A specific address here is taken as
// one of them. `0.0.0.0` cannot be — it names every interface, so there is no address to accept
// — and that setup needs MULMOTERMINAL_ALLOWED_ORIGINS to say which one is actually opened. The
// startup warning prints whichever set it ended up with, because a browser that cannot attach
// otherwise looks like a broken server (#956).
//
// Both are opt-in and nothing follows from leaving them alone: unset, this is loopback, the
// origin set is empty, and the accepted origins are exactly what they were before #956. Only an
// operator who named a specific address (or listed origins) sees any of it change — and what
// changes for them is the result they were reaching for by naming it.
export const DEFAULT_BIND_HOST = "127.0.0.1";
export const BIND_HOST = process.env.MULMOTERMINAL_HOST || DEFAULT_BIND_HOST;

// The workspace used as the PTY cwd and as the root for persisted session state. index.ts
// creates it at boot before anything spawns into it.
export const CLAUDE_CWD = process.env.CLAUDE_CWD || path.join(os.homedir(), "mulmoclaude");

/**
 * Is this session running IN the workspace itself, rather than in some project directory?
 *
 * The one place that answers it, because each of the three rules below is a way for a feature
 * gated on this to silently not turn on — and a second implementation would get a different one
 * of them wrong.
 *
 *   - An ABSENT cwd is the workspace. The launch form's blank field means "the server's default"
 *     (CellLaunchForm.vue), and spawnClaudePty defaults `cwd = CLAUDE_CWD`; a cell that never
 *     named a directory must match.
 *   - CANONICALISE first. The cwd arrives from a `?cwd=` query built out of a user preset, so a
 *     trailing slash, a `..` and above all a SYMLINK are all ordinary — a `~/mulmoclaude` that is
 *     a symlink is normal on a dev machine. A path that does not exist falls back to a normalised
 *     string compare rather than throwing: a directory that is gone is a spawn failure, and it is
 *     reported as one elsewhere, not swallowed here.
 *   - EQUALITY, not prefix. `{workspace}/foo` is an ordinary project directory.
 */
export function isWorkspaceCwd(cwd: string | undefined): boolean {
  const resolve = (target: string): string => {
    try {
      return fs.realpathSync(target);
    } catch {
      return path.resolve(target);
    }
  };
  if (!cwd) return true;
  return resolve(cwd) === resolve(CLAUDE_CWD);
}

// MulmoTerminal's own per-session GUI state (tool-result render data + tool-call history)
// lives here, keyed by sessionId (a global UUID) — NOT under the workspace dir, so it stays
// valid regardless of which directory is active.
export const MULMOTERMINAL_HOME = path.join(os.homedir(), ".mulmoterminal");

// Where the user started MulmoTerminal; a `./` path in config.json is read from here.
export const LAUNCH_DIR = launchDirFromArgv(process.argv, process.cwd());

// The passwd entry's home, which an overridden $HOME does not change. Null when the account has none.
function accountHomeDir(): string | null {
  try {
    return os.userInfo().homedir;
  } catch {
    return null;
  }
}

// `.native` resolves symlinks AND letter case (`/var` → `/private/var`, `/USERS/x` → `/Users/x`), so
// two spellings of one directory share a scope. A directory that does not exist keeps its spelling.
function canonicalDir(dir: string): string {
  try {
    return fs.realpathSync.native(dir);
  } catch {
    return dir;
  }
}

// Appended to the names that live outside HOME (the tmux server, the drop directory) — see home-scope.ts.
const accountHome = accountHomeDir();
export const HOME_SCOPE_SUFFIX = homeScopeSuffix(canonicalDir(os.homedir()), accountHome === null ? null : canonicalDir(accountHome));

// A session id is always a UUID (server-generated, or a .jsonl basename). Reject anything
// else so a client can't smuggle CLI flags (e.g. "--resume" followed by a value that claude
// re-parses as a flag) into the spawned process.
export const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

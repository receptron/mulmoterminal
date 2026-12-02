#!/usr/bin/env node

// MulmoTerminal launcher — `npx mulmoterminal` entry point.
//
// Ships the compiled server (build/) + a pre-built client (Vite dist/) and runs the server under
// plain Node; a git checkout runs the TypeScript source through tsx instead (server-launch.js).

import { execSync, spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { homedir, release } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { computeUpdateNotice, isUpdateCheckDisabled } from "./update-check.js";
import { detectNpxCacheDir, npxCacheHintLines } from "./npx-cache-hint.js";
import { remotionCheck } from "./remotion-check.js";
import { avatarCheck } from "./avatar-check.js";
import { configuredRemoteServer, sshTunnelHintLines } from "./ssh-hint.js";
import { planAfterServerExit } from "./server-supervision.js";
import { waitUntilReady } from "./wait-ready.js";
import {
  bindHostFor,
  chooseCwd,
  resolveWorkspace,
  launchTarget,
  pageToOpen,
  OFFICE_PATH,
  companionHostsFor,
  launcherReachHost,
  probeFailureIsPortInUse,
  parsePortArg,
  portInUseAction,
  portInUseMessage,
  secondInstancePrompt,
  runningInstancesPrompt,
  stopCommandFor,
  stopCommandForThis,
  SECOND_INSTANCE_NOTE,
  nodeMeetsMinimum,
  unsupportedNodeMessage,
  MIN_NODE_LABEL,
  serverNodeArgs,
  serverSpawnEnv,
} from "./cli-args.js";
import { ANSWER_DEADLINE_MS, askYesNo } from "./prompt-yes-no.js";
import { hasCommand } from "./has-command.js";
import { liveInstances, servingInstances } from "./instances.js";
import { agentBin, AGENT_BIN_SPEC } from "./agent-bins.js";
import { configuredDefaultAgent, gateFor, isKnownAgent, missingAgentMessage, parseAgentArg, resolveDeclaredAgent } from "./default-agent.js";
import { setProcessTitle } from "./process-title.js";
import { nodeUpgradeGuide } from "./node-install.js";
import { installParentShutdown } from "./child-shutdown.js";
import { serverLaunch } from "./server-launch.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_DIR = join(__dirname, "..");
const SERVER = serverLaunch(PKG_DIR, existsSync);
const SERVER_ENTRY = SERVER.script("index");
const DEFAULT_PORT = 34567;
// The address every port question in this file is about. Read once: a probe that asked about a
// different address than the server binds is #1876, and asking the same variable the server asks
// is what stops that drifting again. Keep the default in step with BIND_HOST in
// server/config/env.ts — a spec asserts the two agree.
const BIND_HOST = bindHostFor(process.env);
// Printed wherever the user is told how to stop a server, so it names a command they actually have.
const STOP_COMMAND = stopCommandFor(PKG_DIR);
// How long to wait for the child to report the address it bound before falling back to guessing
// from BIND_HOST. The message is posted from inside the listen callback, so it arrives when the
// server becomes ready — this only has to outlast boot, which is seconds. Generous because the
// cost of being early is the guess this whole change exists to avoid, and the cost of being late
// is nothing: the banner is gated on an HTTP 200 either way.
const REPORTED_ADDRESS_GRACE_MS = 20_000;

// Only the end of stderr matters for the crash diagnosis; a long-lived server can log
// arbitrarily much before dying, so the tail is bounded.
const STDERR_TAIL_MAX_BYTES = 64 * 1024;

// Single source of truth: read the version from the shipped package.json so
// `--version` never drifts from the published version.
const { version: VERSION } = createRequire(import.meta.url)("../package.json");

// An IPC payload is whatever the other side sent, so its shape is checked rather than assumed.
const isRecordLike = (value) => typeof value === "object" && value !== null;

const log = (msg) => console.log(`\x1b[36m[mulmoterminal]\x1b[0m ${msg}`);
const error = (msg) => console.error(`\x1b[31m[mulmoterminal]\x1b[0m ${msg}`);

// `done` rather than `resolve`: node:path's resolve is imported above, and a shadow of it in the
// one place this file waits is a name a reader has to check twice.
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Non-blocking console notice that a newer version exists — neither `npm i -g` nor a git
// checkout auto-updates. Opt out via MULMOTERMINAL_NO_UPDATE_CHECK / NO_UPDATE_NOTIFIER. The
// same check runs in the server for the web-header badge (the launcher isn't involved under
// `yarn dev`), sharing computeUpdateNotice so the two never drift.
async function checkForUpdate() {
  if (isUpdateCheckDisabled(process.env)) return;
  try {
    const notice = await computeUpdateNotice(PKG_DIR, VERSION);
    if (notice) log(`\x1b[33m${notice}\x1b[0m`);
  } catch {
    // best-effort; never disrupt startup
  }
}

const CONFIG_FILE = join(homedir(), ".mulmoterminal", "config.json");
const KNOWN_AGENTS = Object.keys(AGENT_BIN_SPEC);

// `defaultAgent` out of the user's config, or null. EVERY failure is null: a config file that is
// missing, unreadable or malformed must not stop the app starting, because the whole point of this
// setting is to get people INTO the app. A malformed file is the server's to complain about, where
// the message can be a real one.
function readConfiguredDefaultAgent() {
  try {
    return configuredDefaultAgent(JSON.parse(readFileSync(CONFIG_FILE, "utf8")));
  } catch {
    return null;
  }
}

// The experimental `remoteServer` (#2669): the browser is on another machine, so the launcher opens
// none here even when started without SSH (a service, a remote desktop). A missing or unreadable
// file is simply "not set".
function readRemoteServer() {
  try {
    return configuredRemoteServer(JSON.parse(readFileSync(CONFIG_FILE, "utf8")));
  } catch {
    return false;
  }
}

// The command for `agent`, honouring its `<AGENT>_BIN` override.
//
// The override is the point rather than a detail: the gate used to look for the literal word
// `claude` on PATH while the server ran `process.env.CLAUDE_BIN || "claude"`
// (server/agents/claude/claude.ts). A user who set CLAUDE_BIN to a real install was refused start-up by a
// check asking a different question than the thing it was gating (#2082).
function agentInstalled(agent) {
  const bin = agentBin(agent);
  return bin === null ? false : hasCommand(bin);
}

// PATH tools the app shells out to; mirrors the requirements table in README.md. `required`
// ones back the core grid — without them a developer loses whole views rather than one
// feature — so a miss is an ✗, not an ○.
const PATH_TOOLS = [
  { cmd: "git", required: true, why: "worktrees, per-cell branch/diff, PR footer", hint: "brew install git  ·  apt install git" },
  { cmd: "gh", required: true, why: "PRs & Issues view + one-click PRs", hint: "https://cli.github.com  (then: gh auth login)" },
  // Optional rather than a second required tool: github.com is what the app is built around, and a
  // user with no GitLab project should not be told they are missing something (#981).
  {
    cmd: "glab",
    required: false,
    why: "the PRs & Issues view for gitlab.com projects",
    hint: "brew install glab  (then: glab auth login)",
  },
  {
    cmd: "tmux",
    required: false,
    why: "sessions survive a restart",
    hint: "brew install tmux  ·  apt install tmux  ·  Windows: winget install -e --id marlocarlo.psmux",
  },
  { cmd: "codex", required: false, why: "run OpenAI Codex as an agent", hint: "npm install -g @openai/codex" },
  {
    cmd: "ffmpeg",
    required: false,
    why: "video rendering in the mulmo-script panel",
    hint: "brew install ffmpeg  ·  apt install ffmpeg",
  },
  { cmd: "ollama", required: false, why: "a fully local model via claude-ollama", hint: "https://ollama.com/download" },
];

// The variables WSL exports into a login shell, then the kernel that names itself
// (`…-microsoft-standard-WSL2`, `…-Microsoft` on WSL1) for the processes those variables never
// reach. Mirrors `isWsl()` in server/files/wsl.ts, which this file cannot import: bin runs as
// plain JS before anything is compiled or loaded. Keep the two in step.
function isWslHost() {
  if (process.platform !== "linux") return false;
  return Boolean(process.env.WSL_DISTRO_NAME || process.env.WSL_INTEROP) || /microsoft/i.test(release());
}

// The file dialog is the one requirement that differs per host, so it is checked per host rather
// than listed above: macOS and Windows have one built in and can't be missing it. WSL reaches the
// Windows dialog over interop, and a Linux desktop has whichever toolkit it was installed with —
// zenity's absence there is what makes the picker look broken (#1447).
function fileDialogTool() {
  if (process.platform === "darwin" || process.platform === "win32") return null;
  const why = "the file / folder picker";
  if (isWslHost()) {
    return {
      cmd: "powershell.exe",
      required: false,
      why: `${why}, using the Windows dialog`,
      hint: "enable WSL interop (wsl.conf), or: sudo apt install zenity",
    };
  }
  return {
    cmd: "zenity",
    required: false,
    why: `${why} (kdialog / qarma / yad also work)`,
    hint: "sudo apt install zenity  ·  sudo dnf install zenity",
  };
}

function toolCheckLine({ cmd, required, why, hint }) {
  if (hasCommand(cmd)) return `  ✓ ${cmd} — ${why}`;
  const head = required ? `  ✗ ${cmd} — not found, needed for ${why}` : `  ○ ${cmd} — optional (${why})`;
  return `${head}\n      → ${hint}`;
}

// What a launch says for itself when a question it asked went unanswered. Built from the constant
// rather than typed out, so the sentence cannot come to name a deadline nobody waits any more.
const unansweredNote = () => `No answer in ${Math.round(ANSWER_DEADLINE_MS / 1000)}s — starting the second instance anyway, as with no terminal to ask.`;

// Which agent this machine is being asked to run by default, and therefore which binary has to be
// there. Claude Code stays REQUIRED while nothing is declared — that is the setup nearly everyone
// has, and a silent fallback would leave them guessing which agent answered. Declare one and the
// gate follows the declaration instead (#2082).
//
// Exits rather than returning a failure: every branch here is "this machine cannot do what was
// asked", and the caller has nothing to add. Returns the declaration so the server can be told.
function passStartupGate(args) {
  const cliAgent = parseAgentArg(args);
  if (cliAgent !== null && !isKnownAgent(cliAgent)) {
    error(cliAgent === "" ? "--agent needs an agent name." : `Unknown agent for --agent: ${cliAgent}`);
    error(`Agents:  ${KNOWN_AGENTS.join(", ")}`);
    process.exit(1);
  }
  const configAgent = readConfiguredDefaultAgent();
  if (configAgent !== null && !isKnownAgent(configAgent)) {
    error(`Unknown "defaultAgent" in ${CONFIG_FILE}: ${configAgent}`);
    error(`Agents:  ${KNOWN_AGENTS.join(", ")}`);
    process.exit(1);
  }
  const declaredAgent = resolveDeclaredAgent({ cliAgent, configAgent });
  const gate = gateFor(declaredAgent);
  if (!agentInstalled(gate.agent)) {
    missingAgentMessage(gate, agentBin(gate.agent)).forEach((line) => error(line));
    process.exit(1);
  }
  log(gate.declared ? `Default agent: ${gate.agent} ✓` : "Claude Code CLI ✓");
  return declaredAgent;
}

// `npx mulmoterminal init` — idempotent first-run setup. Environment/CLI checks + the
// optional interactive-config launch live here (PATH-command detection); the config
// derivation + write is server/cli-init.ts, run the way the server is (server-launch.js).
async function runInit(initArgs) {
  log("Setting up MulmoTerminal…\n");

  const hasClaude = agentInstalled("claude");
  // Imported here so a normal launch never loads the version check or reaches its network.
  const { checkVersions } = await import("./check-versions.js");
  const versionHints = await checkVersions({ claudeBin: hasClaude ? agentBin("claude") : null });

  const nodeOk = nodeMeetsMinimum(process.versions.node);
  console.log(nodeOk ? `  ✓ Node ${process.versions.node}` : `  ✗ Node ${process.versions.node} — MulmoTerminal needs ≥ ${MIN_NODE_LABEL}`);
  versionHints.node.forEach((line) => console.log(line));

  if (hasClaude) {
    console.log("  ✓ Claude Code CLI");
    versionHints.claude.forEach((line) => console.log(line));
  } else {
    console.log("  ✗ Claude Code CLI — not found");
    console.log("      → npm install -g @anthropic-ai/claude-code   (then run `claude` and log in)");
  }

  [...PATH_TOOLS, fileDialogTool()].filter(Boolean).forEach((tool) => console.log(toolCheckLine(tool)));
  const remotionLine = await remotionCheck(PKG_DIR);
  if (remotionLine) console.log(remotionLine);
  const avatarLine = avatarCheck(PKG_DIR);
  if (avatarLine) console.log(avatarLine);

  // Config half: derive working-dir presets from Claude history + write config.json.
  console.log("");
  const initExit = await new Promise((res) => {
    const child = spawn(process.execPath, [...SERVER.loaderArgs, SERVER.script("cli-init"), ...initArgs], {
      cwd: PKG_DIR,
      env: { ...process.env },
      stdio: "inherit",
    });
    child.on("exit", (code) => res(code ?? 0));
  });
  if (initExit) {
    process.exitCode = initExit;
    error("Setup did not complete — see the error above.");
    return;
  }

  // Offer the interactive skill only in a real terminal; a non-TTY run (CI / piped input)
  // must never block waiting on stdin.
  if (hasClaude && process.stdin.isTTY && (await askYesNo("\nConfigure interactively now with the /mulmoterminal-config skill? [y/N] ")) === "yes") {
    log("Launching Claude — use  /mulmoterminal-config  (or just ask it to configure MulmoTerminal).");
    spawn("claude", ["Use the mulmoterminal-config skill to configure MulmoTerminal."], { stdio: "inherit" });
    return;
  }
  if (hasClaude) log("Later: run `claude` in any project and use  /mulmoterminal-config");
  // Pinned to @latest: an unpinned `npx` reuses whatever it already has cached, so the very
  // command printed for someone to type next would start an older version than the one they
  // just set up with.
  log("Setup done. Start MulmoTerminal:  npx mulmoterminal@latest");
}

// `npx mulmoterminal google <command>` — Google account linking. Consent needs a
// loopback listener on this machine, so it can't be driven from the web UI (a phone
// browser can't reach 127.0.0.1 here); the flow lives in server/cli-google.ts, run the way the
// server is (server-launch.js).
function runGoogle(googleArgs) {
  return new Promise((res) => {
    const child = spawn(process.execPath, [...SERVER.loaderArgs, SERVER.script("cli-google"), ...googleArgs], {
      cwd: PKG_DIR,
      env: { ...process.env },
      stdio: "inherit",
    });
    child.on("exit", (code) => {
      process.exitCode = code ?? 0;
      res();
    });
  });
}

// WSL has no Linux browser to open (and often no `xdg-open` either), so the URL goes to the
// Windows shell — `start` through cmd.exe, which is what opens the user's real browser. It exits
// 0, unlike `explorer.exe`, so a failure here still means a failure.
function pickOpenCommand() {
  if (process.platform === "darwin") return "open";
  if (process.platform === "win32") return "start";
  if (isWslHost()) return 'cmd.exe /c start ""';
  return "xdg-open";
}

// Resolve with true if the SERVER could bind `port`, false otherwise — which is the question
// choosePort needs answered, and not the same as "is anyone using this port". A bind collides
// only with the same address (measured), so the probe uses the one the server will use. It
// bound the `::` wildcard until #1876, which answered "free" for a port a running MulmoTerminal
// held on loopback and so kept the second-instance guard from ever firing.
// Resolves { free, address } — `address` is what the OS says this bind LANDED ON, which is the
// only answer that survives every spelling of a host (`0:0:0:0:0:0:0:0` reports `::`, `localhost`
// reports `::1`, `127.1` reports `127.0.0.1`). Null when the probe could not ask.
function canBind(port, host) {
  return new Promise((resolve) => {
    const probe = createServer();
    // A failed probe is not automatically a taken port — see probeFailureIsPortInUse.
    probe.once("error", (err) => resolve({ free: !probeFailureIsPortInUse(err), address: null }));
    probe.once("listening", () => {
      const bound = probe.address();
      const address = bound !== null && typeof bound !== "string" ? bound.address : null;
      probe.close(() => resolve({ free: true, address }));
    });
    probe.listen(port, host);
  });
}

// Free means free on the requested address AND on every companion that address implies — see
// companionHostsFor, which is asked about what the kernel bound rather than about what was typed.
// Sequential rather than parallel: two probes racing for the same port would report the second
// busy against the first, which is this file's own bug wearing a different hat.
//
// Resolves { free, address } so the caller learns the concrete address too: it is the honest
// fallback for the readiness poll, and unlike BIND_HOST it needs no interpreting.
async function isPortFree(port) {
  const primary = await canBind(port, BIND_HOST);
  if (!primary.free || primary.address === null) return primary;
  for (const host of companionHostsFor(primary.address)) {
    if (!(await canBind(port, host)).free) return { free: false, address: primary.address };
  }
  return primary;
}

// Can `localhost` reach anything OTHER than the server this launcher is about to start? (#1889)
//
// The browser is sent to `localhost` so a user's saved layout stays where it has always been, and
// `localhost` resolves to BOTH `::1` and `127.0.0.1` (measured). `isPortFree` already proves
// `127.0.0.1` is free for every launch — `companionHostsFor` requires it — but nothing asks about
// `::1`, so a stranger holding the v6 loopback could answer a browser that resolves that way.
//
// Asked by BINDING rather than by classifying the host string, which is this file's rule
// throughout: free means nobody is there, and that is true whether the server is about to take
// `::1` itself (a `::1` or `::` bind) or leave it empty. Both are answers the browser can only
// reach us with. A machine with no IPv6 fails EADDRNOTAVAIL, which probeFailureIsPortInUse
// correctly reports as "not in use" — and there `localhost` is v4-only, so it is unambiguous.
//
// Must run BEFORE the server is spawned, or the server's own `::1` listener answers the probe.
async function localhostReachesOnlyUs(port) {
  return (await canBind(port, "::1")).free;
}

function printReadyBanner(url, stopCommand) {
  const bar = "\x1b[32m" + "─".repeat(48) + "\x1b[0m";
  console.log(`\n${bar}`);
  console.log(`\x1b[32m  ✓ MulmoTerminal is ready\x1b[0m`);
  console.log(`\x1b[32m  → ${url}\x1b[0m`);
  console.log(`\x1b[32m  Press Ctrl+C to stop — or \`${stopCommand}\` from any terminal.\x1b[0m`);
  console.log(`${bar}\n`);
}

// The two flag decisions live in cli-args.js so they can be checked without a process to
// exit; this turns a decision into the message and the exit.
function decideOrExit(choice) {
  if ("error" in choice) {
    error(choice.error);
    process.exit(1);
  }
  return choice;
}

// Resolve the workspace directory claude runs in (and whose sessions the sidebar
// lists), always absolute. An explicit --cwd that isn't an existing directory is a hard
// error (catches typos before launch); an inherited one is the workspace the server creates.
const isDirectory = (abs) => existsSync(abs) && statSync(abs).isDirectory();

function resolveCwd(args) {
  return decideOrExit(resolveWorkspace(chooseCwd(args, process.env), process.cwd(), isDirectory)).path;
}

// Ask the OS for a free port (listen on 0) and return the one it assigned, or null. Only
// reached once someone has said yes to a second instance.
//
// On BIND_HOST for the same reason isPortFree is (#1876): a port the OS calls free on the
// wildcard can be taken on the address the server will actually bind, and handing back one of
// those sends the user to a second instance that cannot start.
//
// And the number it comes back with is then run through isPortFree, which checks EVERY address
// this launch needs (probeHostsFor). Asking the OS for a free port only asks about one of them,
// so a wildcard bind could otherwise be handed a number whose loopback is already held — the
// same shadowing that put a stranger behind the ready banner.
async function findEphemeralPort() {
  const offered = await new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(null));
    probe.once("listening", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
    probe.listen(0, BIND_HOST);
  });
  if (offered === null) return null;
  const checked = await isPortFree(offered);
  return checked.free ? { port: offered, address: checked.address } : null;
}

// What the non-TTY branch says: the same words, minus the question nobody is being asked.
const runningInstancesWarning = (running) => runningInstancesPrompt(running, STOP_COMMAND).replace(/\nStart another one anyway\? \[y\/N\] $/, "");

// Ask about an ALREADY-RUNNING server, whatever port this one will use. Declining exits 0: the
// user answered the question that was asked, which is not a failure.
//
// An UNANSWERED question is not a declined one — it means the same as having had nobody to ask,
// so it ends where the branch above does. `isTTY` is what hid that case: it says a terminal
// is attached, and a Windows wrapper that redirects only stdout and stderr is attached to a
// console no human can type into, so the launch waited for an answer forever (#2090).
async function confirmNoRunningInstance() {
  // servingInstances rather than liveInstances alone: a pid that is merely ALIVE is not still
  // ours, and a reused one made this question permanent on the reported machine (#2090). It costs
  // one lookup, and only once the registry is non-empty — which is to say, almost never.
  const running = await servingInstances(liveInstances());
  if (running.length === 0) return;
  if (!process.stdin.isTTY) {
    log(runningInstancesWarning(running));
    log(SECOND_INSTANCE_NOTE);
    return;
  }
  const answer = await askYesNo(runningInstancesPrompt(running, STOP_COMMAND));
  if (answer === "no") process.exit(0);
  if (answer === "unanswered") log(unansweredNote());
  log(SECOND_INSTANCE_NOTE);
}

// Stop, because the port asked for is taken and this launch has no way to agree to another one.
const stopForPortInUse = (requested, explicit) => {
  error(portInUseMessage(requested, explicit));
  process.exit(1);
};

async function pickPort(requested, explicit) {
  const asked = await isPortFree(requested);
  if (asked.free) return { port: requested, address: asked.address };
  // No SILENT fallback: starting a second server on another port without saying so is how
  // someone ends up with two sharing one home directory without knowing (#611).
  if (portInUseAction(explicit, process.stdin.isTTY) === "stop") stopForPortInUse(requested, explicit);
  // Same rule as confirmNoRunningInstance: unanswered means nobody was there, which this function
  // has already decided about one line above — including the message, which is all a log gets.
  const answer = await askYesNo(secondInstancePrompt(requested));
  if (answer === "unanswered") stopForPortInUse(requested, explicit);
  if (answer === "no") process.exit(1);
  const fallback = await findEphemeralPort();
  if (fallback === null) {
    error("No free port could be found for a second instance.");
    process.exit(1);
  }
  log(SECOND_INSTANCE_NOTE);
  return fallback;
}

// The port, the address a probe of it landed on, and whether `localhost` can reach anything but us
// on it — settled together because all three have to be known BEFORE the spawn, which is the only
// moment `::1` can be asked about honestly (see localhostReachesOnlyUs).
async function choosePort(requested, explicit) {
  const chosen = await pickPort(requested, explicit);
  return { ...chosen, localhostIsUnambiguous: await localhostReachesOnlyUs(chosen.port) };
}

// What the launcher does the moment the server answers: say where it is, and open it there.
//
// `url` is where the BROWSER goes and `note` is what launchTarget wants said about that choice —
// two different facts since #1889, and the note is null whenever the URL already covers it.
function announceReady(url, note, noOpen, sshHint, port) {
  printReadyBanner(url, stopCommandForThis(STOP_COMMAND, port, liveInstances()));
  // Either the address a widened bind serves other machines on, or why the browser was NOT sent
  // to `localhost`. Null whenever the URL above already said everything.
  if (note) log(note);
  // Over SSH the browser is on the other machine (see ssh-hint.js): say how to reach it, open nothing.
  if (sshHint) {
    sshHint.forEach((line) => log(line));
    return;
  }
  if (noOpen) return;
  try {
    // The command is a hardcoded literal; url is built by browserUrl from a numeric port, so it
    // is http://localhost:<n>.
    execSync(`${pickOpenCommand()} ${url}`, { stdio: "pipe" });
  } catch {
    log(`Open your browser: ${url}`);
  }
}

// Spawn the server on `port` and report the child via `onChild` (so signal handlers target the
// live process). Resolves with HOW that server ended — code, signal, whether it ever reached the
// port, and the tail of its stderr — and exits the process nowhere: what an exit means is
// superviseServer's decision, and keeping the two apart is what makes the second one testable.
function runServer({ port, probedAddress, localhostIsUnambiguous, noOpen, office, launch, onChild }) {
  const { cwd, declaredAgent } = launch;
  return new Promise((resolveExit) => {
    log(`Starting MulmoTerminal on port ${port}...`);
    // stderr is piped (and passed through) so a fatal boot error can be inspected once the
    // child closes — a half-unpacked npx cache entry crashes here with ERR_MODULE_NOT_FOUND,
    // and without reading stderr the launcher cannot tell that from a real bug.
    // The .env comes from where the user ran the command — the spawn's own cwd is the
    // package directory, so serverNodeArgs makes that path absolute (#795).
    const server = spawn(process.execPath, serverNodeArgs(SERVER.loaderArgs, SERVER_ENTRY, process.cwd(), port, declaredAgent), {
      cwd: PKG_DIR,
      env: serverSpawnEnv(process.env, cwd),
      // "ipc" is the fourth entry and the reason the readiness check can stop guessing: the
      // server posts { type: "listening", address } from inside its listen callback, and only it
      // knows what BIND_HOST actually resolved to. Without a channel here that message is a
      // no-op, which is what its own comment in server/index.ts says.
      stdio: ["inherit", "inherit", "pipe", "ipc"],
    });
    let stderrTail = "";
    server.stderr.on("data", (chunk) => {
      process.stderr.write(chunk);
      stderrTail = (stderrTail + chunk.toString()).slice(-STDERR_TAIL_MAX_BYTES);
    });
    onChild(server);

    // The address to check is the one the CHILD REPORTS, not one derived from BIND_HOST — three
    // rounds of review found three different spellings BIND_HOST can take that a guess gets
    // wrong (`::` vs `::1`, `localhost` resolving per-platform, a printed `localhost` that a
    // browser re-resolves). server/infra/http/loopback.ts already argued this for its own question:
    // "classifying the requested string cannot be made right … asking after the fact answers all
    // of them, because the kernel has already resolved whatever was typed" (#1876).
    //
    // The BIND_HOST guess survives only as the fallback for a server that sends nothing, and it
    // starts on a timer so such a server is not left without a banner.
    let readyStarted = false;
    let cancelReady = () => {};
    // Takes a CONCRETE address — callers resolve first, and a caller that cannot does not call.
    //
    // Two different questions, and #1889 is what happens when one answer is given to both. The
    // POLL asks "did the server we started come up", so it uses the address the child reported
    // binding — that is #1876's fix and it stays. The URL asks "where does this user's browser
    // keep its state", and the only answer that does not empty the app is the one it has always
    // been given: see browserUrl.
    // `serverSaysLocalhostIsOurs` is the child's own report and OUTRANKS the probe when present.
    // The probe ran before the child existed, so it cannot see a process that claimed EITHER
    // loopback during the boot — only the child knows how its own binds went (Codex, PR #1903).
    // `undefined` means the child said nothing about it, and then the probe is all there is.
    const beginReady = (reachHost, serverSaysLocalhostIsOurs) => {
      if (readyStarted) return;
      readyStarted = true;
      const localhostIsOurs = localhostIsUnambiguous && serverSaysLocalhostIsOurs !== false;
      const { url, note } = launchTarget(reachHost, port, localhostIsOurs);
      cancelReady = waitUntilReady(
        port,
        () => announceReady(pageToOpen(url, office), note, noOpen, sshTunnelHintLines(process.env, port, readRemoteServer(), office ? OFFICE_PATH : ""), port),
        {
          host: reachHost,
        },
      );
    };
    // The same message answers a second question now: whether this lifetime ever bound at all,
    // which is what a restart is allowed to depend on. Recorded BEFORE the address is looked at —
    // a server that bound an address the launcher cannot poll still bound (see beginReady).
    let served = false;
    server.on("message", (msg) => {
      if (!isRecordLike(msg) || msg.type !== "listening") return;
      served = true;
      if (typeof msg.address !== "string") return;
      const reported = launcherReachHost(msg.address);
      // Absent rather than false when the field is missing, so "an older child said nothing" and
      // "this child could not take it" stay different answers.
      if (reported) beginReady(reported, typeof msg.localhostIsOurs === "boolean" ? msg.localhostIsOurs : undefined);
    });
    // The fallback runs ONLY on an address we can name without asking anyone. Guessing from a
    // NAME is what the child's report exists to replace, and a fallback that guessed anyway just
    // re-opened the hole on a slow boot (round 5, P1): with MULMOTERMINAL_HOST=localhost the
    // child can bind `::1` while a stranger owns 127.0.0.1, and an unresolved `localhost` poll
    // reaches the stranger. So a name gets no fallback — it gets a sentence saying why.
    // The probe's own answer first — it came from the kernel, so it needs no interpreting and it
    // covers every spelling BIND_HOST could have been. launcherReachHost only turns a wildcard
    // into something connectable; BIND_HOST is the last resort and returns null for a name.
    const guessed = probedAddress ? launcherReachHost(probedAddress) : launcherReachHost(BIND_HOST);
    const fallbackReady = setTimeout(() => {
      // No report, so no v6 answer either — the probe is all this path ever had.
      if (guessed) return beginReady(guessed, undefined);
      if (!readyStarted)
        log(`Started, but ${BIND_HOST} is a name and the server has not reported which address it bound — not guessing. It may still be starting.`);
    }, REPORTED_ADDRESS_GRACE_MS);
    fallbackReady.unref?.();

    // `close`, not `exit`: it fires only once the piped stderr has fully drained, so the
    // whole crash output — including a trailing `_npx/<hash>` line that can arrive after
    // `exit` — is in `stderrTail` before we inspect it.
    server.on("close", (code, signal) => {
      cancelReady();
      // Left armed, this child's 20s fallback would fire after a restart and announce the NEW
      // child as if it were the old one — banner, browser and all.
      clearTimeout(fallbackReady);
      resolveExit({ code, signal, served, stderrTail });
    });
  });
}

// One supervised lifetime after another: run the server, then decide from HOW it ended whether to
// bring it back. Recursive rather than a loop so what the earlier lifetimes established is a
// parameter — there is no mutable counter to drift from the attempt it describes. Resolves only for
// a taken port, which is the one outcome its caller has something to say about.
async function superviseServer(serverSpec, priorLifetimes) {
  // A restart must not open a second browser tab: the user's is still open and reconnecting. The
  // banner does reprint, which is the point — it says the URL is live again.
  const exit = await runServer({ ...serverSpec, noOpen: serverSpec.noOpen || priorLifetimes.restarts > 0 });
  const everServed = priorLifetimes.everServed || exit.served;
  // Reaching the port is the only evidence that the lifetime before this one was not a failure.
  const consecutiveFailures = (exit.served ? 0 : priorLifetimes.consecutiveFailures) + 1;
  const plan = planAfterServerExit({ code: exit.code, signal: exit.signal, everServed, consecutiveFailures, platform: process.platform });
  if (plan.action === "port-in-use") return; // the caller names who has the port and stops
  if (plan.action === "stop") return stopForServerExit(plan, exit); // leaves the process; never comes back
  log(plan.reason);
  await sleep(plan.delayMs);
  return superviseServer(serverSpec, { restarts: priorLifetimes.restarts + 1, everServed, consecutiveFailures });
}

// The end of the line: say why (when there is something the server did not already say), pass on
// the npx-cache diagnosis if this was one, and leave with the server's own code.
function stopForServerExit(plan, exit) {
  if (plan.reason) error(plan.reason);
  if (exit.code !== 0) {
    const cacheDir = detectNpxCacheDir(exit.stderrTail);
    if (cacheDir) npxCacheHintLines(cacheDir, process.platform).forEach((line) => error(line));
  }
  process.exit(exit.code ?? 1);
}

function printHelp() {
  console.log(`
Usage: npx mulmoterminal@latest [command] [options]

Commands:
  (none)            Start the server (default)
  init              First-run setup: check your environment, seed working-directory
                    presets from your Claude Code history, and write
                    ~/.mulmoterminal/config.json (idempotent — safe to re-run)
  stop [--force]    Stop the running server(s), from any terminal — you do not have
                    to find the one you started it in ("stop --help" for the rest)
  google login      Link a Google account (browser consent, on this machine) so the
                    Calendar tool and the phone's google.calendar.* commands can run
  room <cmd>        Take part in a conversation room from a shell:
                    room read <id> / room post <id> <text…> / room list.
                    Needs a running server
  plugin <cmd>      Install a gui-chat-protocol plugin from npm, a GitHub release or a .tgz
                    into the workspace: plugin add <npm name | github:owner/repo[#tag] | ./x.tgz> [--yes] /
                    plugin remove <name> / plugin list ("plugin --help" for the rest).
  app <tool> [json] Call an app (GUI tool) for this cell when the user names it, even if its
                    group is off for the folder; "app list" names them ("app --help" for the rest).
                    A running server picks the change up a moment later
  remote-token [--new]
                    Print (or first write) the token a gateway needs to reach this
                    server through its gatewayPort, in ~/.mulmoterminal/remote-token

Options:
  --agent <id>      Which agent a new cell starts as, and the one start-up checks for
                    instead of Claude Code (claude, codex, antigravity, grok, muse,
                    copilot, cursor). Also settable as "defaultAgent" in
                    ~/.mulmoterminal/config.json; this flag wins and is not saved.
  --cwd <dir>       Working directory claude runs in (default: current directory; relative paths allowed)
  --port <number>   Server port (default: ${DEFAULT_PORT}; the PORT environment variable is
                    used when this flag is absent). If it is in use, you are asked
                    whether to start a second instance on a free port; with a port
                    named, or with no terminal to ask, startup stops instead.
  --office          Open in office mode: one chat with the agent, with the terminals
                    and the grid out of the way. The same server; the full app stays
                    at the address without /office.
  --no-open         Don't open the browser automatically
  --version         Show version
  --help            Show this help
`);
}

/**
 * Where a port nobody typed on this command line came from.
 *
 * A `PORT` can arrive from a shell profile or direnv, so the number alone leaves the user no way
 * to see why we wanted it (#1861 review). Both facts are said out loud because they are separate
 * surprises: we are asking for a port they may have meant for something else, and — unlike a
 * `--port` launch — that variable is still in every cell, since it is theirs and the launcher
 * only decides what it ADDS (see serverSpawnEnv).
 *
 * It says ASKING FOR, not taking. This prints before confirmNoRunningInstance, choosePort and the
 * bind, any of which can end the launch — so "taking" was a completed action claimed twenty lines
 * before anything was attempted (Codex round 2). Printing it later instead would lose it on the
 * busy-port path, which is the one where "why does it want 34601?" is the actual question.
 */
function notePortFromEnvironment(port) {
  log(`Port ${port} comes from the PORT environment variable — that is the port MulmoTerminal is asking for.`);
  log(`  Terminals inside cells inherit that PORT too, as in any shell you exported it from.`);
}

// The subcommands whose code is loaded only when asked for. A Map, so `toString` is not one.
const LAZY_SUBCOMMANDS = new Map([
  ["stop", async (rest) => (await import("./stop.js")).runStop(rest)],
  ["remote-token", async (rest) => (await import("./remote-token.js")).runRemoteToken(rest)],
  ["room", async (rest) => (await import("./room.js")).runRoom(rest)],
  ["plugin", async (rest) => (await import("./plugin.js")).runPlugin(rest)],
  ["app", async (rest) => (await import("./app.js")).runApp(rest)],
]);

async function main() {
  const args = process.argv.slice(2);

  if (args[0] === "init") {
    await runInit(args.slice(1));
    return;
  }

  if (args[0] === "google") {
    await runGoogle(args.slice(1));
    return;
  }

  const subcommand = LAZY_SUBCOMMANDS.get(args[0]);
  if (subcommand) {
    await subcommand(args.slice(1));
    return;
  }

  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  if (args.includes("--version")) {
    console.log(`mulmoterminal ${VERSION}`);
    return;
  }

  // Before anything that spawns: on an old Node the server dies on its own node flags, and what
  // it prints says nothing about the version.
  if (!nodeMeetsMinimum(process.versions.node)) {
    const upgrade = nodeUpgradeGuide(process.execPath, process.platform, process.env);
    console.error(unsupportedNodeMessage(process.versions.node, process.execPath, upgrade));
    process.exit(1);
  }

  checkForUpdate();

  const declaredAgent = passStartupGate(args);

  if (!existsSync(SERVER_ENTRY)) {
    error(`Server entry not found at ${SERVER_ENTRY}`);
    process.exit(1);
  }

  const { port: requestedPort, explicit: portExplicit } = decideOrExit(parsePortArg(args, process.env, DEFAULT_PORT));
  if (portExplicit && !args.includes("--port")) notePortFromEnvironment(requestedPort);
  const noOpen = args.includes("--no-open");
  const office = args.includes("--office");
  const cwd = resolveCwd(args);
  log(`Workspace: ${cwd}`);

  // Registered once; always targets the live child across restarts and bind-retries.
  let child = null;
  const trackChild = (c) => {
    child = c;
  };
  installParentShutdown(() => child);

  // The probe above can still lose to something binding the port in the same instant, in
  // which case the server exits 75 and runServer returns. Same answer as the probe: say who
  // has it rather than moving to a port nobody asked for.
  // Before anything about PORTS: is one already running at all? A clash on the same port is only
  // the visible half — `--port <free>` used to start a second instance in silence, and the two
  // then share ~/.mulmoterminal (#1061). Non-TTY says it and carries on rather than hanging on a
  // prompt nobody can answer: a script that asked for a server should still get one.
  await confirmNoRunningInstance();

  // The address comes back with the port because the PROBE learned it from the kernel, which is
  // the one answer that needs no interpreting (#1876). It is the fallback the readiness poll uses
  // when the child reports nothing.
  const { port, address: probedAddress, localhostIsUnambiguous } = await choosePort(requestedPort, portExplicit);
  // Named only now, because the port is half the name — and named at all so that the user who
  // loses this terminal has something to search for (#1820). The server child names itself the
  // same, so `pkill mulmoterminal` reaches whichever half is found first.
  setProcessTitle(port);
  const supervised = { port, probedAddress, localhostIsUnambiguous, noOpen, office, launch: { cwd, declaredAgent }, onChild: trackChild };
  await superviseServer(supervised, { restarts: 0, everServed: false, consecutiveFailures: 0 });
  error(portInUseMessage(port, portExplicit));
  process.exit(1);
}

main();

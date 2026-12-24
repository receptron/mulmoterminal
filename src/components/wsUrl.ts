// Pure builder for the terminal WebSocket URL. Kept separate from Terminal.vue so
// the query it sends — including ?gui=0, which tells the server to run a plain dev
// terminal (no GUI MCP) — is unit-testable without xterm/WebSocket.
import { CONTINUES_PARAM, OPENING_PARAM } from "../../common/closedSession";
import { isRemoteHost, pathOnHost } from "./remoteCell";
import type { RunCommand } from "./runCommand";
import type { TerminalAgent } from "../../common/sessionAgent";
import { isUsableTerminalSize, type TerminalSize } from "../../common/terminalSize";

// The geometry the terminal has ALREADY been fitted to, so the pty is spawned at it instead of the
// server's 120x30 default and a first `resize` frame that goes missing costs nothing (#1178). Left
// off when it isn't a size the server would accept anyway — the server then keeps its default and
// waits for the resize frame, exactly as before this was sent.
function appendSize(params: URLSearchParams, size: TerminalSize | null | undefined): void {
  if (!size || !isUsableTerminalSize(size)) return;
  params.set("cols", String(size.cols));
  params.set("rows", String(size.rows));
}

// What the launch form picked for THIS session (#584), overriding the directory's own
// default. Either half may be absent: a bare model is a valid pick on the default
// Anthropic backend.
export interface LaunchChoice {
  provider?: string | null;
  model?: string | null;
}

export interface TerminalWsUrlInput {
  host: string; // location.host
  secure: boolean; // location.protocol === "https:"
  sessionId: string | null; // resume this session; null => fresh session
  cwd?: string | null | undefined; // launch in this directory
  devTerminal?: boolean | undefined; // grid dev terminal: no GUI MCP (?gui=0)
  launch?: LaunchChoice | null | undefined; // picked at launch; absent => the directory's default
  size?: TerminalSize | null | undefined; // the fitted geometry, so the pty is born at it
  // A CUSTOM AGENT (#1414): the id of one of the user's own ways of starting Claude Code. Only the
  // ID travels — the server resolves it against the configured list, which is the allowlist, the
  // same way a launcher index is resolved. Absent => the `claude` binary.
  customAgent?: string | null | undefined;
  // A second login (#2215): the id of a configured account. Read by the server for a NEW session
  // only — a resumed one keeps the account it was started on. Absent => the default login.
  account?: string | null | undefined;
}

// The two session-terminal endpoints (/ws for claude, /ws/codex for codex) send the
// identical session/cwd/gui query, so they share this assembly — only the path differs.
function sessionTerminalWsUrl(path: string, { host, secure, sessionId, cwd, devTerminal, launch, size, customAgent, account }: TerminalWsUrlInput): string {
  const params = new URLSearchParams();
  if (sessionId) params.set("session", sessionId);
  if (cwd) params.set("cwd", cwd);
  if (devTerminal) params.set("gui", "0");
  // Only sent when the user picked one — an absent param is what tells the server to use
  // the directory's own provider/model.
  if (launch?.provider) params.set("provider", launch.provider);
  if (launch?.model) params.set("model", launch.model);
  // Claude only in practice — the other agents have no wrapper of their own — but sent from the
  // shared assembly because that is where the session query lives, and a param the server ignores
  // is cheaper than a second builder that could drift from this one.
  if (customAgent) params.set("customAgent", customAgent);
  if (account) params.set("account", account);
  appendSize(params, size);
  const qs = params.toString();
  const suffix = qs ? `?${qs}` : "";
  const proto = secure ? "wss:" : "ws:";
  return `${proto}//${host}/${path}${suffix}`;
}

export function buildTerminalWsUrl(input: TerminalWsUrlInput): string {
  return sessionTerminalWsUrl("ws", input);
}

export type RunWsUrlInput = { host: string; secure: boolean; cwd?: string | null; size?: TerminalSize | null } & (
  | { index: number } // position in the directory's script.json (the server resolves it)
  | { buttonId: string; session: string | null; agent: TerminalAgent; model: string | null } // a header run:"shell" button, re-resolved server-side
);

// The command-terminal endpoint. The browser sends only a REFERENCE — a script INDEX
// or a header button id (+ the session context to resolve it against) — never a raw
// command; the server reads the allowlist (<cwd>/script.json or the merged header
// config), resolves the command, and runs it in <cwd>.
export function buildRunWsUrl(input: RunWsUrlInput): string {
  const params = new URLSearchParams();
  if ("buttonId" in input) {
    params.set("buttonId", input.buttonId);
    if (input.session) params.set("session", input.session);
    params.set("agent", input.agent);
    if (input.model) params.set("model", input.model);
  } else {
    params.set("index", String(input.index));
  }
  if (input.cwd) params.set("cwd", input.cwd);
  appendSize(params, input.size);
  const proto = input.secure ? "wss:" : "ws:";
  return `${proto}//${input.host}/ws/run?${params.toString()}`;
}

/** An entry of the configured launcher list, as the page that asks for it has it. */
export interface ConfiguredLauncher {
  index: number;
  label: string;
}

export interface LaunchWsUrlInput {
  host: string;
  secure: boolean;
  sessionId: string | null; // reattach this persistent launcher session; null => fresh
  cwd?: string | null;
  launcher?: ConfiguredLauncher; // the server resolves it by its label, or by its position if too old to
  shell?: boolean; // run the OS default shell ($SHELL) — no configured index (the header "new terminal" button)
  size?: TerminalSize | null; // the fitted geometry, so the pty is born at it
}

// The launcher-terminal endpoint (a configured shell/codex/command, or the OS default shell).
// Persistent & reattachable like /ws: the browser sends the launcher's LABEL and index (config is the allowlist)
// — or `shell=1` for the OS default shell, which needs no index — plus the session id to reattach.
export function buildLaunchWsUrl({ host, secure, sessionId, cwd, launcher, shell, size }: LaunchWsUrlInput): string {
  const params = new URLSearchParams();
  if (sessionId) params.set("session", sessionId);
  if (cwd) params.set("cwd", cwd);
  if (shell) params.set("shell", "1");
  else if (launcher) {
    params.set("launcher", String(launcher.index));
    // As JSON: a label the length cap split inside a character is not a string a URL can carry.
    params.set("label", JSON.stringify(launcher.label));
  }
  appendSize(params, size);
  const proto = secure ? "wss:" : "ws:";
  return `${proto}//${host}/ws/launch?${params.toString()}`;
}

export interface AgentWsUrlInput {
  host: string;
  secure: boolean;
  sessionId: string | null; // reattach/resume this session; null => fresh
  cwd?: string | null;
  devTerminal?: boolean; // grid dev terminal: no GUI MCP (?gui=0). Single view omits it => GUI MCP.
  size?: TerminalSize | null; // the fitted geometry, so the pty is born at it
  account?: string | null | undefined; // a second login (#2215); codex reads it, the others ignore it
}

// Every non-Claude agent has its own endpoint, and they differ only in the path: persistent &
// reattachable like /ws, and the browser sends the MulmoTerminal session id, which the server maps
// to that agent's own conversation id. Claude keeps `buildTerminalWsUrl` because /ws carries one
// thing these don't — the launch form's provider/model choice.
//
// A Record rather than a string built from the name, so adding an agent to TERMINAL_AGENTS without
// giving it an endpoint fails to compile instead of producing a 404 URL at runtime.
const AGENT_WS_PATH: Record<Exclude<TerminalAgent, "claude">, string> = {
  codex: "ws/codex",
  antigravity: "ws/antigravity",
  grok: "ws/grok",
  muse: "ws/muse",
  copilot: "ws/copilot",
  cursor: "ws/cursor",
};

export function buildAgentWsUrl(agent: Exclude<TerminalAgent, "claude">, input: AgentWsUrlInput): string {
  return sessionTerminalWsUrl(AGENT_WS_PATH[agent], input);
}

// What a connection slot is pointed at, as far as choosing an endpoint is concerned. Named
// separately from the connection manager's own `ConnTarget` so this module stays free of it
// — TypeScript is structural, so a `ConnTarget` satisfies this.
export interface ConnTargetUrlInput {
  cwd: string | null;
  devTerminal: boolean;
  // An ephemeral Run cell: the browser sends a REFERENCE (script index / button id), never a command.
  command: RunCommand | null;
  // A configured launcher, or the OS default shell.
  launcher: ConfiguredLauncher | { shell: true } | null;
  // Which agent this slot runs. Absent means Claude, the default.
  agent?: TerminalAgent;
  // A custom agent's id, when this slot was started from one (#1414). It rides `agent: "claude"`,
  // because that is what it runs — the id only decides which command line spawns it.
  customAgent?: string | null;
  // The account this slot's session is started on (#2215), or null/absent for the default login.
  account?: string | null;
  launch?: LaunchChoice | null;
  // The remote host this slot's terminal runs on (#3506), reached through this server's gateway; absent is local.
  remoteHost?: string | null;
}

// A command cell's endpoint: a script.json entry by index, or a header shell button by id
// (+ the session context to re-resolve it server-side).
function runCommandWsUrl(command: RunCommand, host: string, secure: boolean, size: TerminalSize | null): string {
  return command.source === "button"
    ? buildRunWsUrl({ host, secure, size, cwd: command.cwd, buttonId: command.buttonId, session: command.session, agent: command.agent, model: command.model })
    : buildRunWsUrl({ host, secure, size, cwd: command.cwd, index: command.index });
}

// Which endpoint a slot connects to. The order is the rule: a Run command is ephemeral and
// outranks everything; then a configured launcher; then the slot's own agent; then a Claude
// session, the default. Getting it wrong is silent and destructive-adjacent — a restored codex
// cell that falls through to `/ws` comes back as Claude, and a command cell that does re-runs its
// script as an agent session.
//
// `host`/`secure` are parameters rather than reads of `location`, which is what lets this be
// exercised at all. `size` is the terminal's already-fitted geometry: every endpoint here spawns a
// pty, and one born at the browser's size never draws a frame at the server's default.
// `opening` names the user's opening of the session, and null says the slot goes on with one it had
// (common/closedSession.ts); a Run command has none.
export function connWsUrl(
  target: ConnTargetUrlInput,
  resumeId: string | null,
  host: string,
  secure: boolean,
  size: TerminalSize | null = null,
  opening?: string | null,
): string {
  const url = new URL(localConnWsUrl(target, resumeId, host, secure, size));
  if (resumeId !== null && opening !== undefined && !target.command) {
    if (opening === null) url.searchParams.set(CONTINUES_PARAM, "1");
    else url.searchParams.set(OPENING_PARAM, opening);
  }
  if (isRemoteHost(target.remoteHost)) url.pathname = pathOnHost(target.remoteHost, url.pathname);
  return url.toString();
}

function localConnWsUrl(target: ConnTargetUrlInput, resumeId: string | null, host: string, secure: boolean, size: TerminalSize | null): string {
  if (target.command) return runCommandWsUrl(target.command, host, secure, size);
  if (target.launcher) {
    return "shell" in target.launcher
      ? buildLaunchWsUrl({ host, secure, size, sessionId: resumeId, cwd: target.cwd, shell: true })
      : buildLaunchWsUrl({ host, secure, size, sessionId: resumeId, cwd: target.cwd, launcher: target.launcher });
  }
  if (target.agent && target.agent !== "claude") {
    return buildAgentWsUrl(target.agent, {
      host,
      secure,
      size,
      sessionId: resumeId,
      cwd: target.cwd,
      devTerminal: target.devTerminal,
      account: target.account,
    });
  }
  return buildTerminalWsUrl({
    host,
    secure,
    size,
    sessionId: resumeId,
    cwd: target.cwd,
    devTerminal: target.devTerminal,
    launch: target.launch,
    customAgent: target.customAgent,
    account: target.account,
  });
}

// `mulmoterminal app` (#3741): call an app (a GUI tool) for a cell when the user names it, even when
// that cell's folder has not switched the app's group on. What the arguments ask for, and what is
// printed — the effects live in app.js.
import { readPort } from "./cli-args.js";

export const DEFAULT_PORT = 34567;

export const APP_USAGE = [
  "Usage: mulmoterminal app list",
  "       mulmoterminal app describe <tool>",
  "       mulmoterminal app [call] <tool> ['<arguments as JSON>' | -] [--session <id>] [--port <n>]",
  "",
  "  list      The apps (GUI tools) this MulmoTerminal offers, with their group.",
  "  describe  What one app is for and the JSON arguments it takes (its JSON Schema).",
  "  <tool>    Call one for a cell; its card opens on that cell's Canvas. `-` reads the JSON",
  "            from standard input; no arguments means {}. Write `call <tool>` for an app",
  "            named list, describe or call.",
  "",
  "  --session The cell's session (default: MULMOTERMINAL_SESSION_ID, set in every agent cell).",
  "  --port    The server (default: MULMOTERMINAL_PORT, then PORT, then 34567).",
  "",
  "Use it when the user asks for a particular app by name. It is refused for a session limited",
  "to other groups, exactly as the agent's own call would be.",
].join("\n");

const VALUE_FLAGS = new Set(["--session", "--port"]);

// The server's SESSION_ID_RE (server/config/env.ts): checked here so a typo is a bad argument (exit 2)
// rather than a call the server turns down.
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function splitFlags(args) {
  const flags = {};
  const positional = [];
  for (let at = 0; at < args.length; at += 1) {
    if (VALUE_FLAGS.has(args[at])) {
      flags[args[at]] = args[at + 1];
      at += 1;
    } else positional.push(args[at]);
  }
  return { flags, positional };
}

/** The port to talk to — `--port`, else MULMOTERMINAL_PORT, else PORT, else the default (as `room`) —
 *  or an error: a port that was named but is not 1..65535 is refused, never replaced by the default,
 *  which could be a different server (the launcher's own rule, cli-args.js). */
export function portFrom(flagValue, env) {
  if (flagValue !== undefined) return readPort(flagValue, "--port");
  if (env.MULMOTERMINAL_PORT) return readPort(env.MULMOTERMINAL_PORT, "MULMOTERMINAL_PORT");
  if (env.PORT) return readPort(env.PORT, "PORT");
  return { port: DEFAULT_PORT };
}

function listArgs(json, extra, flags, port) {
  if (json !== undefined || extra.length > 0) return { error: "list takes no arguments" };
  if (flags["--session"] !== undefined) return { error: "list names every app; --session is for a call" };
  return { action: "list", port };
}

function describeArgs(toolName, extra, flags, port) {
  if (toolName === undefined || toolName === "-") return { error: "name the app to describe (mulmoterminal app list names them)" };
  if (extra.length > 0) return { error: "describe takes one app name" };
  if (flags["--session"] !== undefined) return { error: "describe is the same for every cell; --session is for a call" };
  return { action: "describe", port, toolName };
}

/** What was asked: help, the list, a call (its JSON still unparsed), or an error to print. */
export function parseAppArgs(args, env) {
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) return { help: true };
  const { flags, positional } = splitFlags(args);
  if (Object.values(flags).some((value) => value === undefined || value.startsWith("-"))) return { error: "--session and --port need a value" };
  const chosen = portFrom(flags["--port"], env);
  if ("error" in chosen) return { error: chosen.error };
  const { port } = chosen;
  // `call` is the explicit form, so an app named list or describe can still be called.
  const explicitCall = positional[0] === "call";
  const [first, json, ...extra] = explicitCall ? positional.slice(1) : positional;
  const unknownFlag = positional.find((word) => word.startsWith("-") && word !== "-");
  if (unknownFlag !== undefined) return { error: `unknown option ${unknownFlag}` };
  if (first === undefined || first === "-") return { error: "name the app to call (mulmoterminal app list names them)" };
  // Not narrowed by a session: what a call may reach is the session's restriction, and the tools
  // list narrows by the groups a cell's MCP config registered instead, which would under-report.
  if (!explicitCall && first === "list") return listArgs(json, extra, flags, port);
  if (!explicitCall && first === "describe") return describeArgs(json, extra, flags, port);
  if (extra.length > 0) return { error: "give the arguments as one JSON object, quoted" };
  const sessionId = flags["--session"] ?? env.MULMOTERMINAL_SESSION_ID;
  if (!sessionId) return { error: "no cell to show it in: run this inside a MulmoTerminal agent cell, or pass --session <id>" };
  if (!SESSION_ID.test(sessionId)) return { error: `${sessionId} is not a session id (the uuid after mt- in the cell's tmux session)` };
  return { action: "call", port, sessionId, toolName: first, json: json ?? "{}" };
}

/** The JSON arguments as an object, or an error to print. */
export function parseArgumentsJson(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch (err) {
    return { error: `the arguments are not JSON: ${err instanceof Error ? err.message : String(err)}` };
  }
  return value !== null && typeof value === "object" && !Array.isArray(value) ? { value } : { error: "the arguments must be a JSON object" };
}

/** `GET /api/tools`'s answer, one line per app. */
export function listLines(body) {
  const tools = body && Array.isArray(body.tools) ? body.tools : [];
  // A tool in no group is not an app (it starts or drives other sessions) and is refused by a call.
  const lines = tools
    .filter((tool) => tool && typeof tool.toolName === "string" && typeof tool.group === "string")
    .map((tool) =>
      [tool.toolName, tool.group ? `(${tool.group})` : "", tool.description ? `— ${String(tool.description).split(". ")[0]}` : ""].filter(Boolean).join("  "),
    );
  return lines.length > 0 ? lines : ["No apps are offered."];
}

/** `GET /api/apps/<tool>`'s answer: the description, then the argument schema as JSON. */
export function describeLines(body) {
  if (!body || typeof body.name !== "string") return ["The server did not describe the app."];
  const heading = [body.name, typeof body.group === "string" ? `(${body.group})` : ""].filter(Boolean).join("  ");
  return [heading, "", String(body.description ?? ""), "", "Arguments (JSON Schema):", JSON.stringify(body.parameters ?? {}, null, 2)];
}

/** A call's answer (MCP's CallToolResult) as the text to print and the exit code. */
export function callOutcome(body) {
  const content = body && Array.isArray(body.content) ? body.content : [];
  const text = content
    .filter((part) => part && part.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n");
  if (body && body.isError === true) return { text: text || "the app refused the call", exitCode: 1 };
  return { text, exitCode: 0 };
}

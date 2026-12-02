// `mulmoterminal app` (#3741): call an app (a GUI tool) for a cell when the user names it, even when
// that cell's folder has not switched the app's group on. What the arguments ask for, and what is
// printed — the effects live in app.js.

export const DEFAULT_PORT = 34567;

export const APP_USAGE = [
  "Usage: mulmoterminal app list",
  "       mulmoterminal app <tool> ['<arguments as JSON>' | -] [--session <id>] [--port <n>]",
  "",
  "  list      The apps (GUI tools) this MulmoTerminal offers, with their group.",
  "  <tool>    Call one for a cell; its card opens on that cell's Canvas. `-` reads the JSON",
  "            from standard input; no arguments means {}.",
  "",
  "  --session The cell's session (default: MULMOTERMINAL_SESSION_ID, set in every agent cell).",
  "  --port    The server (default: MULMOTERMINAL_PORT, then PORT, then 34567).",
  "",
  "Use it when the user asks for a particular app by name. It is refused for a session limited",
  "to other groups, exactly as the agent's own call would be.",
].join("\n");

const VALUE_FLAGS = new Set(["--session", "--port"]);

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

/** The port to talk to: `--port`, else MULMOTERMINAL_PORT, else PORT, else the default (as `room`). */
export function portFrom(flagValue, env) {
  const named = Number(flagValue ?? (env.MULMOTERMINAL_PORT || env.PORT));
  return Number.isInteger(named) && named > 0 ? named : DEFAULT_PORT;
}

/** What was asked: help, the list, a call (its JSON still unparsed), or an error to print. */
export function parseAppArgs(args, env) {
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) return { help: true };
  const { flags, positional } = splitFlags(args);
  if (Object.values(flags).some((value) => value === undefined || value.startsWith("-"))) return { error: "--session and --port need a value" };
  const port = portFrom(flags["--port"], env);
  const [first, json, ...extra] = positional;
  if (first === "list") return extra.length > 0 || json !== undefined ? { error: "list takes no arguments" } : { action: "list", port };
  if (extra.length > 0) return { error: "give the arguments as one JSON object, quoted" };
  const sessionId = flags["--session"] ?? env.MULMOTERMINAL_SESSION_ID;
  if (!sessionId) return { error: "no cell to show it in: run this inside a MulmoTerminal agent cell, or pass --session <id>" };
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
  const lines = tools
    .filter((tool) => tool && typeof tool.toolName === "string")
    .map((tool) =>
      [tool.toolName, tool.group ? `(${tool.group})` : "", tool.description ? `— ${String(tool.description).split(". ")[0]}` : ""].filter(Boolean).join("  "),
    );
  return lines.length > 0 ? lines : ["No apps are offered."];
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

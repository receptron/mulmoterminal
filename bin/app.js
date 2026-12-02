// `mulmoterminal app` — the effects: reading standard input and talking to the running server.
import { APP_USAGE, callOutcome, describeLines, listLines, parseAppArgs, parseArgumentsJson } from "./app-command.js";

const REQUEST_TIMEOUT_MS = 120_000;

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function requestJson(url, init) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error([`${url} answered ${res.status}`, body && body.error].filter(Boolean).join(": "));
    return body;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      // Only this command stops waiting: the app keeps running on the server, as an agent's own MCP
      // call does when the agent gives up, and its card still arrives when it finishes.
      throw new Error(`${url} did not answer within ${REQUEST_TIMEOUT_MS / 1000}s; the app may still finish and show its card`, { cause: err });
    }
    if (err instanceof TypeError) throw new Error(`MulmoTerminal is not answering at ${url} — is it running?`, { cause: err });
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export const defaultEffects = () => ({
  env: process.env,
  readStdin,
  requestJson,
  out: (line) => console.log(line),
  err: (line) => console.error(line),
});

export async function runAppCommand(args, effects = defaultEffects()) {
  const parsed = parseAppArgs(args, effects.env);
  if ("help" in parsed) return (effects.out(APP_USAGE), 0);
  if ("error" in parsed) return (effects.err(parsed.error), effects.err(APP_USAGE), 2);
  const base = `http://127.0.0.1:${parsed.port}`;
  try {
    if (parsed.action === "list") {
      listLines(await effects.requestJson(`${base}/api/tools`)).forEach((line) => effects.out(line));
      return 0;
    }
    if (parsed.action === "describe") {
      describeLines(await effects.requestJson(`${base}/api/apps/${encodeURIComponent(parsed.toolName)}`)).forEach((line) => effects.out(line));
      return 0;
    }
    const json = parseArgumentsJson(parsed.json === "-" ? await effects.readStdin() : parsed.json);
    if ("error" in json) return (effects.err(json.error), 2);
    const body = await effects.requestJson(`${base}/api/apps/call`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId: parsed.sessionId, toolName: parsed.toolName, arguments: json.value }),
    });
    const { text, exitCode } = callOutcome(body);
    if (text) (exitCode === 0 ? effects.out : effects.err)(text);
    return exitCode;
  } catch (err) {
    effects.err(err instanceof Error ? err.message : String(err));
    return 1;
  }
}

export async function runApp(args = []) {
  process.exit(await runAppCommand(args));
}

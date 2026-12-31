// GUI chat-protocol MCP server, built per session and served over HTTP from the
// main mulmoterminal process (see the `/api/mcp/:sessionId` route in server/index.ts).
// Registers one MCP tool per enabled plugin (from server/plugins-registry.js,
// driven by plugins/plugins.json) and acts as a thin bridge to the host routes:
//
//   tool call  ->  POST /api/plugin/<toolName>         (the dispatch route)
//              ->  envelope { data, message, instructions, title? }
//              ->  POST /api/agent/toolResult           (store + publish; data gates it)
//              ->  return message+instructions text to claude
//
// Tools are registered straight from gui-chat-protocol ToolDefinitions: the
// JSON-schema `parameters` is passed through as the MCP inputSchema (no zod). This
// is the same shape MulmoClaude's broker uses (server/agent/mcp-server.ts), and it
// is why we drive the low-level Server API directly instead of McpServer.registerTool
// (which expects a zod raw shape) — so a shared plugin package's JSON-schema
// definition becomes an MCP tool without translation.
//
// The form round-trip is NOT a blocking call: the user's answer comes back by being
// typed into the PTY (see the GUI panel / form view), so every tool returns at once.
//
// Previously this ran as a per-session stdio subprocess that claude spawned via
// --mcp-config. It now lives in-process and is exposed over Streamable HTTP so the
// agent can reach it from anywhere (host or, later, a Docker sandbox) without us
// shipping the server code + tsx into the agent's environment. The session id and
// the host base URL are passed in by the caller instead of via env.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { ListToolsRequestSchema, CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { randomUUID } from "node:crypto";
import { toolDefinitions } from "../infra/tools/plugins-registry.js";
import { offeredTools, routeToolCall, withoutWithheld, SUBMIT_TRANSLATION_TOOL_NAME, type ToolRoute } from "./tool-gate.js";
import { undeclaredKindRefusal } from "./view-dispatch-kind.js";
import { toolGroupServerId, GUI_SERVER_ID, type ToolGroup } from "../../common/toolGroups.js";
import { interpretToolEnvelope } from "./tool-envelope.js";
import { dispatchFailure, refusalReason } from "./dispatch-failure.js";
import { agentNarration, toolArgsForDispatch } from "./spreadsheet-path-args.js";
import { artifactsRoot } from "../backends/plugins/artifacts.js";
import { isRecord } from "../../common/isRecord.js";
import { SESSION_HEADER } from "../backends/files/presentPathRoot.js";
import type { GuiCallRecorder } from "./gui-call-history.js";
import { messageOf } from "../errors.js";

// Shape of the dispatch route's response (POST /api/plugin/<tool>). `data` gates
// whether a toolResult is published to the GUI; the rest is narration/metadata.

const postTo = (url: string, body: unknown, headers: Record<string, string>): Promise<Response> =>
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  const res = await postTo(url, body, headers);
  if (!res.ok) throw new Error(dispatchFailure(url, res.status, null));
  return res;
}

/** The plugin's answer to a tool call; a refusal throws with the plugin's reason, when it gave one. */
async function dispatchTool(name: string, url: string, args: unknown, sessionId: string): Promise<unknown> {
  const res = await postTo(url, args, { [SESSION_HEADER]: sessionId });
  if (res.ok) return res.json();
  const reason = refusalReason(await res.json().catch(() => null));
  throw new Error(dispatchFailure(url, res.status, reason === null ? null : agentNarration(name, reason, null, artifactsRoot)));
}

// The worker-only result tool used by the hidden translation chat (see
// translateViaHiddenChat in server/index.ts). It is NOT a plugin: the worker calls it
// to hand its structured answer straight back, so the broker special-cases it (POST
// to /api/translation/submit WITH the session id) instead of the /api/plugin path.
// Advertised only when `submitTranslationTool` is set, so normal chats never see it.
const SUBMIT_TRANSLATION_TOOL = {
  name: SUBMIT_TRANSLATION_TOOL_NAME,
  description:
    "Report the finished translation. Call this EXACTLY ONCE with a `translations` array of the " +
    "translated strings, in the same order and length as the input. This is the only way to return " +
    "the result — do not print it as text.",
  inputSchema: {
    type: "object",
    properties: { translations: { type: "array", items: { type: "string" } } },
    required: ["translations"],
  },
} as const;

// A gate's refusal, or a `kind` the tool's schema does not offer — the View's own dispatch
// (view-dispatch-kind.ts). Null when the call may be dispatched.
const refusalOf = (route: ToolRoute, name: string, args: unknown): string | null =>
  route.kind === "refused"
    ? route.message
    : undeclaredKindRefusal(
        name,
        toolDefinitions.find((definition) => definition.name === name),
        args,
      );

/**
 * Build a fresh GUI MCP server bound to one chat session. Stateless: create one
 * per request (Streamable HTTP in stateless mode forbids reusing a transport, and
 * the server has no per-connection state beyond the captured `sessionId`).
 *
 * @param sessionId  the chat session whose GUI panel should render tool results
 * @param baseUrl    the mulmoterminal host origin to POST plugin dispatch + results to
 * @param opts.submitTranslationTool  expose the worker-only `submitTranslation` tool
 *                                    (set only for hidden translation-worker sessions)
 * @param opts.group  serve only one GROUP of the GUI tools (the `/api/mcp/<group>/<id>` URLs,
 *                    which exist so a directory can enable a subset through Claude Code's own
 *                    per-folder MCP config). Null/absent = every tool, the single view's URL.
 * @param opts.restrictedTo  the groups this SESSION was limited to at spawn (#3033), applied on
 *                           every url; null/absent = not limited.
 * @param opts.history  feed each call into the tools pane's call history. Set only for agents
 *                      that have no hooks of their own — see mcp/gui-call-history.ts, which
 *                      also explains why claude must NOT get one.
 */
export function buildGuiMcpServer(
  sessionId: string,
  baseUrl: string,
  opts: {
    submitTranslationTool?: boolean;
    group?: ToolGroup | null;
    history?: GuiCallRecorder | null;
    carriesAllTools?: boolean;
    restrictedTo?: readonly ToolGroup[] | null;
    withheld?: readonly string[];
  } = {},
): Server {
  const group = opts.group ?? null;
  const restrictedTo = opts.restrictedTo ?? null;
  const withheld = opts.withheld ?? [];
  // Whether this session already reaches every tool on the all-tools url, in which case a group
  // url of ours has nothing left to add and stands down (see tool-gate.ts).
  const carriesAllTools = !!opts.carriesAllTools;
  // The advertised server name follows the id a group is expected to be registered under, so
  // what a user sees in `claude mcp list` matches what they wrote in their own config.
  const serverName = group === null ? GUI_SERVER_ID : toolGroupServerId(group);
  const server = new Server({ name: serverName, version: "0.0.0" }, { capabilities: { tools: { listChanged: true } } });

  // Both layers of the worker AND group gates live in mcp/tool-gate.ts (pure/tested): the
  // offer is filtered here, and anything outside it that gets named anyway is refused below.
  const isWorker = !!opts.submitTranslationTool;
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: offeredTools(isWorker, withoutWithheld(toolDefinitions, withheld), SUBMIT_TRANSLATION_TOOL, group, carriesAllTools, restrictedTo),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    const route = routeToolCall(name, isWorker, group, carriesAllTools, restrictedTo, withheld);

    // Worker-only result tool: deliver the structured translations back to the
    // waiting request (keyed by session id), bypassing the plugin dispatch path.
    if (route.kind === "submit-translation") {
      await postJson(`${baseUrl}/api/translation/submit`, { sessionId, translations: isRecord(args) ? args.translations : undefined });
      return { content: [{ type: "text", text: "Translation received. You are done." }] };
    }

    // The tools pane's call history, for an agent that cannot report its own (codex, agy).
    // Recorded around the DISPATCH so a slow plugin shows as "running…" while it runs, which
    // is what claude's PreToolUse gives the pane. Null for claude — its hooks already report
    // this same call — and for the hidden translation worker, which has no pane.
    const history = opts.history ?? null;
    const toolUseId = randomUUID();
    const startedAt = Date.now();
    const started = () => history?.start({ toolUseId, toolName: name, toolInput: args });
    const finished = (toolOutput: unknown, status: "completed" | "failed") =>
      history?.end({ toolUseId, toolName: name, toolInput: args, toolOutput, durationMs: Date.now() - startedAt, status });

    const refusal = refusalOf(route, name, args);
    if (refusal !== null) {
      // Recorded, not skipped: a tool the agent named and was refused is precisely what someone
      // reading the history is looking for.
      started();
      finished(refusal, "failed");
      return { content: [{ type: "text", text: refusal }], isError: true };
    }

    started();
    try {
      // Dispatch to the plugin's server-side handler, then interpret its envelope (tool-envelope.ts).
      // The session id travels as a header, not in the body: the args are the tool's own
      // schema and every plugin sees them. It is what lets a relative `path` be read as
      // "relative to the directory THIS cell runs in" (backends/files/presentPathRoot.ts);
      // plugins that don't care never look at it.
      const dispatchedArgs = toolArgsForDispatch(name, args ?? {}, artifactsRoot);
      const parsed = await dispatchTool(name, `${baseUrl}/api/plugin/${name}`, dispatchedArgs, sessionId);
      const { publish, narration: workspaceNarration } = interpretToolEnvelope(isRecord(parsed) ? parsed : {});
      const narration = agentNarration(name, workspaceNarration, parsed, artifactsRoot);

      // A GUI toolResult, only when there is data to render.
      if (publish) {
        // The header says an agent's own tool produced this, which is what tells it from a card the
        // browser put in the pane for a file the user opened (routes/tool-routes.ts).
        await postJson(`${baseUrl}/api/agent/toolResult`, { sessionId, toolName: name, uuid: randomUUID(), ...publish }, { [SESSION_HEADER]: sessionId });
      }
      finished(narration, "completed");
      return { content: [{ type: "text", text: narration }] };
    } catch (err) {
      // The dispatch route answered non-2xx, or its JSON was unreadable. Closing the entry here
      // is the same reason PostToolUseFailure is registered alongside PostToolUse for claude:
      // without it a failed call sits on "running…" for the life of the session. The error still
      // propagates — the SDK turns it into the agent's error response, as before.
      finished(messageOf(err), "failed");
      throw err;
    }
  });

  return server;
}

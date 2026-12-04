// The surface the agent's MCP client talks to, and the one endpoint that only exists because
// of it.
//
// /api/mcp/:sessionId is the in-process GUI MCP server over Streamable HTTP; claude (wired up
// by session/spawn/setup/mcp-config.ts) POSTs JSON-RPC there. /api/translation/submit is where the hidden
// translation worker reports its answer, through the broker's worker-only submitTranslation
// tool — it is a landing point for that tool and nothing else, which is why it sits with the
// MCP surface rather than with the translation routes (#548).
import { ALWAYS_ON_URL_PARAM, withheldToolsFor } from "../../common/alwaysOnToolGroups.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { Express, Request, Response } from "express";

import { PORT, SESSION_ID_RE } from "../config/env.js";
import { buildGuiMcpServer } from "../mcp/broker.js";
import { holdToolListStream } from "../mcp/toolListStreams.js";
import type { GuiCallRecorder } from "../mcp/gui-call-history.js";
import {
  translationWorkerIds,
  markSessionToolGroup,
  sessionToolGroups,
  markAllToolsSession,
  hasAllGuiTools,
  guiGroupRestriction,
  guiGroupRestrictionsHydrated,
} from "../session/registry.js";
import { groupsWithin } from "../mcp/tool-gate.js";
import { isToolGroup, TOOL_GROUPS, type ToolGroup } from "../../common/toolGroups.js";
import { isRecord } from "../../common/isRecord.js";
import { TOOL_GROUPS_CHANNEL } from "../../common/toolGroupsAnnouncement.js";
import { entitledToolGroups, bridgeResolvableSessions, resolveBridgeSession } from "../session/bridge-session.js";
import { ancestorPids } from "../infra/process/process-tree.js";
import { tmuxPanePids } from "../infra/process/tmux.js";
import { submitTranslation } from "../session/scheduled/translation-worker.js";
import { translationSubmitOutcome } from "../session/scheduled/translation-submit.js";
import { toolDefinitions, toolSummaries } from "../infra/tools/plugins-registry.js";
import { servedToolGroup } from "../infra/tools/servedToolGroup.js";
import { appCallRequest, isAppName } from "./appCallRequest.js";
import { appCallRefusal } from "../../common/appCallRefusal.js";

// No session teardown in stateless mode, so DELETE is refused.
const rejectDelete = (_req: Request, res: Response) => res.status(405).set("Allow", "GET, POST").json({ error: "method not allowed" });

// GET opens the stream that says the tool list changed (#3714): installed plugins are read again while
// the server runs, and an agent that already listed its tools re-lists when told.
function openToolListStream(req: Request, res: Response) {
  // Express routes HEAD through GET handlers, and a stream answered to HEAD would never end.
  if (req.method === "HEAD") return res.status(405).set("Allow", "GET, POST").end();
  const { sessionId, group } = req.params;
  if (typeof group === "string" && !isToolGroup(group)) return res.status(404).json({ error: `unknown tool group: ${group}` });
  if (typeof sessionId !== "string" || !SESSION_ID_RE.test(sessionId)) return res.status(400).json({ error: "invalid sessionId" });
  // The SDK's own GET handler answers 406 to a client that does not ask for a stream; so does this one.
  if (!(req.headers.accept ?? "").includes("text/event-stream")) return res.status(406).json({ error: "accept must include text/event-stream" });
  return holdToolListStream(res, sessionId);
}

// A session's tool groups are LEARNED, and the client cannot predict when: the browser is
// handed the session id before claude is even spawned, so the panel's first question about it
// is normally asked before claude's MCP client has connected. Without a push, that first "no"
// would stand until the user collapsed and re-expanded the cell.

export interface McpRouteDeps {
  publish: (channel: string, data: unknown) => void;
  /**
   * A recorder for this session's GUI tool calls, or null to record nothing. Resolved per
   * request rather than per session id up front: a session's agent is known only once its PTY
   * exists, and the same id is asked about again on every later call. See mcp/gui-call-history.ts
   * for which agents get one and why claude must not.
   */
  guiCallHistory: (sessionId: string) => GuiCallRecorder | null;
}

// Sessions whose MCP client has made contact, so the announcement below is sent once per session
// rather than on every tool call. In-memory only: after a restart a session announcing itself
// again is exactly right, since the panel it is telling has also just reconnected.
const announcedSessions = new Set<string>();

// Where a bridge that was told NOTHING finds out who it is serving.
//
// Only muse needs it, and only because a plugin's MCP server is started with a curated
// environment that carries none of ours (server/session/bridge-session.ts). The bridge sends the
// two things it does have — its own pid and its working directory — and gets back the session
// its process tree belongs to, plus the groups that session's directory registered.
//
// Answering `{ sessionId: null }` with a 200 rather than a 404: "no session owns you" is a
// normal state (a muse the user started in a plain terminal, a session that has already ended),
// and the bridge's response to it is to serve no tools, not to report a transport failure.
function resolveBridge(req: Request, res: Response) {
  const body: unknown = req.body;
  const pid = isRecord(body) && typeof body.pid === "number" ? body.pid : null;
  const cwd = isRecord(body) && typeof body.cwd === "string" ? body.cwd : "";
  if (pid === null || !Number.isInteger(pid) || pid <= 1) return res.status(400).json({ error: "pid is required" });
  // `cwd` is read for the log line and NOTHING else: a shared directory is not evidence of
  // anything (see bridge-session.ts), and treating it as such let an unrelated muse claim a cell.
  const sessionId = resolveBridgeSession({ panePids: tmuxPanePids(), ancestors: ancestorPids(pid), resolvableSessions: bridgeResolvableSessions() });
  // Logged on BOTH outcomes, and it is the only place this can be seen: an unresolved bridge is
  // silent by design — it serves an empty toolset — so without this line "muse has no GUI tools"
  // is indistinguishable from "muse was never given any".
  if (!sessionId) {
    console.warn(`[muse] a GUI MCP bridge (pid ${pid}) in ${cwd || "an unknown directory"} belongs to no live muse session — it will serve no tools`);
    return res.json({ sessionId: null, groups: [] });
  }
  const groups = entitledToolGroups(sessionId);
  console.log(`[muse] GUI MCP bridge (pid ${pid}) resolved to session ${sessionId} — groups: ${groups.join(", ") || "none"}`);
  return res.json({ sessionId, groups });
}

interface McpServeOptions {
  group: ToolGroup | null;
  carriesAllTools?: boolean;
  restrictedTo: readonly ToolGroup[] | null;
  withheld?: readonly string[];
}

// The GUI tool groups a spawnBackgroundChat caller limited this session to (#3033), or null. Asked
// on EVERY url: a restricted session is never handed the all-tools one, but a session id is not a
// credential, and a resumed cell loads whatever group urls the worktree's own `.mcp.json` names.
// Waits for the log, so a request right after a restart is not served unrestricted.
async function sessionRestriction(sessionId: string): Promise<readonly ToolGroup[] | null> {
  await guiGroupRestrictionsHydrated;
  return guiGroupRestriction(sessionId);
}

function sessionMcpServer(
  sessionId: string,
  { group, carriesAllTools = false, restrictedTo, withheld = [] }: McpServeOptions,
  guiCallHistory: McpRouteDeps["guiCallHistory"],
): ReturnType<typeof buildGuiMcpServer> {
  // Hidden translation workers (and only they) get the worker-only submitTranslation
  // tool, so a normal chat's tool list stays clean.
  // A translation worker is a hidden claude session with no pane to feed, so it never gets a
  // recorder — asking would only be an extra lookup for a guaranteed null.
  const isWorker = translationWorkerIds.has(sessionId);
  return buildGuiMcpServer(sessionId, `http://127.0.0.1:${PORT}`, {
    submitTranslationTool: isWorker,
    group,
    carriesAllTools,
    restrictedTo,
    withheld,
    history: isWorker ? null : guiCallHistory(sessionId),
  });
}

// An app the USER named, called for a session whose cell may not have that tool's group (#3741):
// `mulmoterminal app <tool>` posts here. It goes through the very server the MCP urls build — the
// all-tools one, with the session's own restriction — so what may be called, how it is dispatched
// and how its card reaches the Canvas cannot differ from an agent's call. Nothing is learned about
// the session: unlike a url it connected to, this says nothing about what its MCP config holds.
type AppDefinition = (typeof toolDefinitions)[number];

/** The app a call or a describe names, or the status and error to answer with. Asked of the live
 *  list, so an installed plugin counts the moment it is loaded; the broker would forward an unknown
 *  name to the dispatch catch-all and surface its 404 as an internal error. */
function offeredApp(toolName: string): { definition: AppDefinition } | { status: number; error: string } {
  const definition = toolDefinitions.find((candidate) => candidate.name === toolName);
  if (definition === undefined) return { status: 404, error: `no app is named ${toolName}; \`mulmoterminal app list\` names them` };
  const refusal = appCallRefusal(toolName, servedToolGroup(toolName));
  return refusal === null ? { definition } : { status: 403, error: refusal };
}

function mountAppCallRoute(app: Express, deps: McpRouteDeps): void {
  // The apps a session can open by name: every grouped one a call accepts, cut to the session's
  // restriction. Not the session's learned groups — reaching outside those is what this is for.
  app.get("/api/apps", async (req, res) => {
    const { sessionId } = req.query;
    if (typeof sessionId !== "string" || !SESSION_ID_RE.test(sessionId)) return res.status(400).json({ error: "sessionId is not a session id" });
    const restrictedTo = await sessionRestriction(sessionId);
    const withinRestriction = (group: ToolGroup | null) => restrictedTo === null || (group !== null && restrictedTo.includes(group));
    const apps = toolSummaries.filter((tool) => "definition" in offeredApp(tool.toolName) && withinRestriction(tool.group));
    return res.json({ apps });
  });

  // What an agent needs to call an app it was not handed as a tool: the arguments it takes.
  app.get("/api/apps/:toolName", (req, res) => {
    const { toolName } = req.params;
    if (!isAppName(toolName)) return res.status(400).json({ error: "toolName is not a tool name" });
    const found = offeredApp(toolName);
    if ("error" in found) return res.status(found.status).json({ error: found.error });
    const { name, description, parameters } = found.definition;
    return res.json({ name, description, group: servedToolGroup(name), parameters });
  });

  app.post("/api/apps/call", async (req, res) => {
    const parsed = appCallRequest(req.body, (id) => SESSION_ID_RE.test(id));
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    const { sessionId, toolName, args } = parsed.value;
    const found = offeredApp(toolName);
    if ("error" in found) return res.status(found.status).json({ error: found.error });
    const server = sessionMcpServer(sessionId, { group: null, restrictedTo: await sessionRestriction(sessionId) }, deps.guiCallHistory);
    const client = new Client({ name: "mulmoterminal-app", version: "0.0.0" });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    try {
      await server.connect(serverSide);
      await client.connect(clientSide);
      return res.json(await client.callTool({ name: toolName, arguments: args }));
    } catch (err) {
      console.error(`[apps] ${toolName} failed for ${sessionId}:`, err);
      return res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
    } finally {
      await client.close();
      await server.close();
    }
  });
}

export function mountMcpRoutes(app: Express, deps: McpRouteDeps): void {
  /**
   * Tell the panel this session's MCP client is up, so anything it asked too early can be re-asked.
   *
   * The pane is handed a session id while the agent is still being spawned, so its first
   * `/api/tools` lands before there is anything to answer with. The GROUP route below already
   * announces (with the groups it just learned) and that fixed the grid; a single-view session
   * connects on the ALL-TOOLS url, learns no group, and so announced nothing — leaving that pane
   * on whatever the too-early answer said for the rest of the session.
   *
   * Deliberately carries NO `groups` field. The grid reads that field to decide whether a cell has
   * the Canvas MCP, and an all-tools session genuinely has no groups to report — sending `[]` would
   * read as "this cell cannot draw" for a session that can. Consumers that need groups ignore a
   * message without them; consumers that only need "ask again" (the tools pane) act on both.
   */
  function announceMcpContact(sessionId: string): void {
    if (announcedSessions.has(sessionId)) return;
    announcedSessions.add(sessionId);
    deps.publish(TOOL_GROUPS_CHANNEL, { sessionId });
  }

  /**
   * Record what reaching us on this URL proves the session can call, and tell the panel — once,
   * on the transition, so the per-request MCP servers don't republish on every tool call.
   *
   * Shared by both routes because the evidence is the same kind: the URL a client connected to.
   * One group for the group URL; every group for the all-tools one.
   */
  function learnToolGroups(sessionId: string, groups: readonly ToolGroup[]): void {
    if (!SESSION_ID_RE.test(sessionId)) return;
    const known = sessionToolGroups(sessionId);
    if (groups.every((group) => known.includes(group))) return;
    for (const group of groups) markSessionToolGroup(sessionId, group);
    deps.publish(TOOL_GROUPS_CHANNEL, { sessionId, groups: sessionToolGroups(sessionId) });
  }

  // We run in STATELESS mode (sessionIdGenerator: undefined): one fresh Server+transport per
  // request, no session header and no initialize handshake required across requests. The SDK
  // forbids reusing a stateless transport, so it is never cached.
  async function handleMcpRequest(req: Request, res: Response, sessionId: string, serve: McpServeOptions) {
    if (!SESSION_ID_RE.test(sessionId)) {
      return res.status(400).json({ error: "invalid sessionId" });
    }
    // Both routes, because both kinds of session are asked about too early. The group route's own
    // announcement below carries the groups it learned; this one only says "I am here".
    announceMcpContact(sessionId);
    const server = sessionMcpServer(sessionId, serve, deps.guiCallHistory);
    // No sessionIdGenerator at all is the SDK's stateless mode. Spelling it `undefined` says
    // the same thing to the runtime but not to the type — the option is exact-optional.
    const transport = new StreamableHTTPServerTransport({});
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      // A cast, which this codebase otherwise refuses — and it asserts only what the SDK itself declares.
      // @modelcontextprotocol/sdk@1.30.0 writes `class StreamableHTTPServerTransport implements Transport`,
      // yet types that class's onclose/onerror/onmessage accessors `T | undefined` while Transport spells
      // them `?: T`. Under exactOptionalPropertyTypes the class therefore fails the interface it claims; the
      // sibling WebStandardStreamableHTTPServerTransport declares them correctly, which is what makes this a
      // declaration bug rather than a real mismatch. Upstream issue (open, names this exact workaround):
      // https://github.com/modelcontextprotocol/typescript-sdk/issues/2083 — drop the cast when it lands.
      await server.connect(transport as unknown as Transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error(`[mcp] request failed for ${sessionId}:`, err);
      if (!res.headersSent) res.status(500).json({ error: "mcp error" });
    }
  }

  // The ALL-TOOLS surface: a session gets this URL from --mcp-config (spawnClaudePty's
  // attachGuiMcp), never from a user's per-folder config, so connecting here is proof it carries
  // the whole GUI MCP — every group, not none.
  //
  // Recorded rather than left implicit because the answer is read from a place that cannot see
  // how the session was spawned: a chat started programmatically (the collections UI) is spawned
  // with the full MCP and then ADOPTED as a grid cell, so the cell attaches with `?gui=0` and is
  // marked a grid session — at which point "no groups learned" is read as "cannot draw" and the
  // Canvas button is withheld from a session that has every drawing tool there is.
  //
  // Grid cells proper are untouched: without --mcp-config they never reach this URL, and what
  // they can call still comes only from what their directory registered.
  // A restricted session reaching it is served only its groups, and recorded as nothing more.
  app.post("/api/mcp/:sessionId", async (req, res) => {
    const { sessionId } = req.params;
    const restrictedTo = await sessionRestriction(sessionId);
    // Two facts, and they are NOT the same one. The groups say which drawing/data/media/external
    // tools the session can call — that is what the Canvas gate reads. This says it carries the
    // WHOLE MCP, which additionally includes the tools belonging to no group at all
    // (spawnBackgroundChat); a directory that registered all four group urls has the first and
    // not the second.
    if (restrictedTo === null) markAllToolsSession(sessionId);
    learnToolGroups(sessionId, groupsWithin(TOOL_GROUPS, restrictedTo));
    return handleMcpRequest(req, res, sessionId, { group: null, restrictedTo });
  });
  app.get("/api/mcp/:sessionId", openToolListStream);
  app.delete("/api/mcp/:sessionId", rejectDelete);

  // One URL per tool group. Registered SECOND so the single-segment route above keeps its
  // meaning ("every tool") — Express matches on segment count, so the two never collide.
  //
  // An unknown group is a 404 rather than a fallback to the all-tools surface: a typo in a
  // user's own `.mcp.json` must not silently hand a directory every tool there is.
  app.post("/api/mcp/:group/:sessionId", async (req, res) => {
    const { group, sessionId } = req.params;
    if (!isToolGroup(group)) return res.status(404).json({ error: `unknown tool group: ${group}` });
    // A group the session was limited out of still connects but serves nothing and is not learned —
    // the stood-down group's "connected, nothing here" rather than a failed server.
    const restrictedTo = await sessionRestriction(sessionId);
    // Reaching us here IS the evidence that this session has the group — nothing else tells
    // us, since the registration lives in the user's own MCP config. Marked before the request
    // is served so a panel asking right after the first ListTools already sees it. Still recorded
    // when the group stands down below: the directory really did register it, and the Canvas gate
    // reads that fact.
    learnToolGroups(sessionId, groupsWithin([group], restrictedTo));
    // A session already holding the all-tools url reaches every one of these tools under a name of
    // its own, so this url serves none of them (#1338). Answerable on the FIRST request only
    // because the spawn recorded it — learning it from whichever url connected first would make
    // the answer depend on connection order.
    // The always-on marker (common/alwaysOnToolGroups.ts) only ever narrows, so trusting the url is safe.
    const withheld = withheldToolsFor(req.query[ALWAYS_ON_URL_PARAM] === "1");
    return handleMcpRequest(req, res, sessionId, { group, carriesAllTools: hasAllGuiTools(sessionId), restrictedTo, withheld });
  });
  // NOT `/api/mcp/resolve`: that is one segment, so the all-tools route above — `/api/mcp/:sessionId`,
  // registered first — swallows it and answers 400 "invalid sessionId". Which it did, silently, until
  // a bridge was run by hand against a live server (the bridge treats an unreachable resolve as "no
  // session" and stands down, so the whole feature failed by serving zero tools with nothing logged).
  app.post("/api/mcp-resolve", resolveBridge);

  app.get("/api/mcp/:group/:sessionId", openToolListStream);
  app.delete("/api/mcp/:group/:sessionId", rejectDelete);

  mountAppCallRoute(app, deps);

  // The array is handed to the waiting request as-is; translateViaHiddenChat validates it.
  app.post("/api/translation/submit", (req, res) => {
    const { status, body } = translationSubmitOutcome(req.body, (id) => SESSION_ID_RE.test(id), submitTranslation);
    return res.status(status).json(body);
  });
}

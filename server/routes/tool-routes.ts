// The tools pane's server side: where a plugin's rendered result is stored, and how the
// pane replays results and call history for a session. The stores arrive as a parameter —
// they are one instance owned by index.ts, and two would each keep their own in-memory
// copy of the same sessions.
import type { Express, Request } from "express";
import { SESSION_ID_RE } from "../config/env.js";
import type { createToolStores } from "../session/tool-store.js";
import { planToolResultUpdate } from "./toolResultPlan.js";
import { stampCardScope, priorCardOf } from "./stampCardScope.js";
import { cwdForSession } from "../session/session-cwd.js";
import type { ToolResult } from "../session/types.js";
import { SESSION_HEADER } from "../backends/files/presentPathRoot.js";
import type { ToolGroup } from "../../common/toolGroups.js";
import type { OpensFiles } from "../../common/opensFiles.js";
import { servedToolGroup } from "../infra/tools/servedToolGroup.js";
import {
  openQuestionOf,
  readAnswerRequest,
  CHAT_SURFACE,
  OVERVIEW_SURFACE,
  QUESTION_SURFACE_PARAM,
  type OpenQuestionResponse,
} from "../../common/askQuestion.js";
import { answerQuestionOnHost } from "../session/answerQuestionOnHost.js";

export interface ToolSummary {
  toolName: string;
  title: string;
  description?: string;
  /** The group this server serves the tool under; null for a tool in none. */
  group?: ToolGroup | null;
  /** The files the app says it opens, for the file tree's "Open in <app>" (#3838). */
  opensFiles?: OpensFiles;
}

export interface ToolRouteDeps {
  stores: ReturnType<typeof createToolStores>;
  /** A result reached a session's pane. `byAgent` is false when the browser put it there (a file
   *  the user opened): only the broker names the calling session in a header. */
  onToolResult?: (sessionId: string, result: ToolResult, byAgent: boolean) => void;
  /** The GUI plugin tools this server exposes, for the pane's "Available Tools" list. */
  toolSummaries: ToolSummary[];
  /** Which tool groups a session actually reached us on — see session/session-tool-groups.ts. */
  sessionToolGroups: (sessionId: string) => ToolGroup[];
  sessionToolGroupsHydrated: Promise<void>;
  /** Does this session carry the WHOLE GUI MCP (it connected on the all-tools url), rather than
   *  the per-group subset its directory registered? Separate from the group list because the
   *  ungrouped tools are reachable only that way — see narrowedTools. */
  hasAllGuiTools: (sessionId: string) => boolean;
  allToolsSessionsHydrated: Promise<void>;
  /** The groups a spawnBackgroundChat caller limited this session to (#3033), or null. */
  guiGroupRestriction: (sessionId: string) => readonly ToolGroup[] | null;
  guiGroupRestrictionsHydrated: Promise<void>;
  /**
   * Is this a GRID cell? The two kinds of session get their GUI tools by different routes, and
   * "no groups learned" means the opposite thing for each — see narrowedTools.
   */
  isGridSession: (sessionId: string) => boolean;
  devTerminalSessionsHydrated: Promise<void>;
  /**
   * Is this session's tool-call history fed by the MCP broker rather than by hooks — i.e. does it
   * hold the GUI tools ALONE? The pane says so, because an empty GUI-only history looks exactly
   * like an agent that ran nothing. Answered server-side because the client cannot work it out
   * from the agent name alone (see mcp/gui-call-history.ts).
   */
  guiOnlyHistory: (sessionId: string) => boolean;
  publish: (channel: string, data: unknown) => void;
  sessionChannel: (id: string) => string;
  /** Whether the question pane is switched on — the same gate the publisher uses. */
  questionPaneEnabled: () => boolean;
  /** Whether the session is stopped on a dialog its agent reported, as opposed to merely having
   *  nudged an idle user. Reported beside the question; absent means the answer is not known. */
  permissionPending?: (sessionId: string) => Promise<boolean>;
  /** The session's newest hook is Claude Code's idle nudge: it is waiting for a message, and no
   *  turn is running. Reported beside `dialogPending`; absent means the answer is not known. */
  idleNudge?: (sessionId: string) => boolean;
  /** The session's agent has posted a hook, so it is past its startup screens (session/agent-startup.ts). Reported beside the other two; absent means the answer is not known. */
  started?: (sessionId: string) => boolean;
  /** The session's agent was started and no hook has been heard since (session/agent-startup.ts):
   *  it may be at a login or the trust dialog. Reported as a pending dialog, since the chat's send
   *  is refused for it as for one, and named `startup` so the client can tell when it has passed. */
  atStartupScreen?: (sessionId: string) => boolean;
}

// An UNGROUPED tool (spawnBackgroundChat) belongs to no group URL, so it cannot have reached a
// grid cell — it is listed only for a session we did not narrow at all.
const hasGroup = (group: ToolGroup | null, groups: readonly ToolGroup[]): boolean => group !== null && groups.includes(group);

/**
 * The tools a session actually has.
 *
 * Narrowing is decided by where the session's tools CAME FROM, which is not the same question as
 * whether it is a grid cell — and reading it as though it were is what hid spawnBackgroundChat
 * from a workspace cell that genuinely had it:
 *
 *   carries the whole GUI MCP (--mcp-config) — has everything, including the tools that belong to
 *       no group and so can be reached through no group url. The single view, a chat spawned with
 *       no cell of its own, and (since the workspace-cell rule) a grid cell in the workspace.
 *   anything else, in the grid — has exactly what its DIRECTORY registered with Claude Code, one
 *       group url at a time. Nothing registered, nothing learned, nothing available: the empty
 *       list here means "has nothing", the opposite of what it means above, and conflating the
 *       two once had a grid cell reporting every tool and offering a Canvas nothing could fill.
 *   limited at spawn (#3033) — has its restriction's groups and nothing else, wherever it runs and
 *       whatever it connected on: the MCP routes serve exactly that, so the pane lists exactly that.
 */
export function narrowedTools(
  tools: readonly ToolSummary[],
  groups: readonly ToolGroup[],
  isGrid: boolean,
  hasAllTools = false,
  restrictedTo: readonly ToolGroup[] | null = null,
): ToolSummary[] {
  if (restrictedTo !== null) return tools.filter((tool) => hasGroup(servedToolGroup(tool.toolName), restrictedTo));
  if (!isGrid || hasAllTools) return [...tools];
  return tools.filter((tool) => hasGroup(servedToolGroup(tool.toolName), groups));
}

// Answering that dialog (#1685). Every client comes through here — the pane beside the terminal and
// the phone alike — so ONE place checks the dialog is still open and ONE decides which bytes reach
// the PTY. The caller sends option INDEXES; nothing it sends is ever written. Its own mount because
// it is the only route here that WRITES to a terminal.
const isFrom = (req: Request, surface: string): boolean => req.query[QUESTION_SURFACE_PARAM] === surface;

/** Whether this request may see and answer a session's dialog: the pane's setting, or a client that
 *  says it is the chat view or the Overview — served regardless, for the reason given at CHAT_SURFACE. */
const questionsServed = (req: Request, deps: Pick<ToolRouteDeps, "questionPaneEnabled">): boolean =>
  deps.questionPaneEnabled() || isFrom(req, CHAT_SURFACE) || isFrom(req, OVERVIEW_SURFACE);

function mountAnswerRoute(app: Express, deps: ToolRouteDeps): void {
  app.post("/api/question/:sessionId/answer", async (req, res) => {
    const { sessionId } = req.params;
    if (!SESSION_ID_RE.test(sessionId)) return res.status(400).json({ error: "invalid sessionId" });
    if (!questionsServed(req, deps)) return res.status(409).json({ ok: false, reason: "closed" });
    const asked = readAnswerRequest(req.body);
    if (!asked) return res.status(400).json({ error: "toolUseId is required" });
    const liveOnly = isFrom(req, OVERVIEW_SURFACE);
    const result = await answerQuestionOnHost(sessionId, asked.toolUseId, asked.picks, (id) => deps.stores.toolCallsStore.get(id), asked.text, liveOnly);
    res.status(result.ok ? 200 : 409).json(result);
  });
}

export function mountToolRoutes(app: Express, deps: ToolRouteDeps): void {
  mountAnswerRoute(app, deps);

  // The GUI toolResult sink. Two callers POST here:
  //   - the MCP broker, after a plugin produces a result (data gates rendering);
  //   - the GUI panel, to persist a plugin view's state change (e.g. a submitted
  //     form's viewState) under the same uuid.
  // We store the result keyed by session id and publish it on that session's channel
  // so the active panel renders/updates it live. Mirrors MulmoClaude's internal
  // toolResult route + applyToolResultToSession.
  app.post("/api/agent/toolResult", async (req, res) => {
    const plan = planToolResultUpdate(req.body);
    if (!plan.ok) {
      return res.status(400).json({ error: plan.error });
    }
    // The card carries the PROJECT it was made in, stamped here — the last place that knows both
    // the payload and the session, and therefore the directory the agent is standing in. Before
    // storing, so a replayed card resolves the same project as the live one (../routes/stampCardScope.ts).
    // The card's project is the one it was MADE in, so an update to an existing card carries the
    // scope forward instead of re-deriving it: this same route persists a view's state change,
    // and a cell can be relaunched in another directory in between.
    const prior = (await deps.stores.toolResultsStore.get(plan.sessionId)).find((result) => result.uuid === plan.stored.uuid);
    const toStore = stampCardScope(plan.toolName, plan.stored, {
      sessionId: plan.sessionId,
      cwdOf: cwdForSession,
      prior: priorCardOf(prior),
    });
    // A dropped result (a collection placeholder the agent's real card has already beaten) must
    // not publish either: the panel would render a card that no reload would bring back.
    const stored = await deps.stores.storeToolResult(plan.sessionId, toStore);

    if (stored && plan.publish) {
      deps.onToolResult?.(plan.sessionId, toStore, req.get(SESSION_HEADER) !== undefined);
      deps.publish(deps.sessionChannel(plan.sessionId), toStore);
      console.log(`[gui] toolResult ${plan.toolName} for ${plan.sessionId}`);
    }
    res.json({ ok: true });
  });

  // The dialog a session is blocked on RIGHT NOW (#1679), rebuilt from the tool-call history the
  // hooks already write. The pane's channel is event-only and usePubSub replays nothing, so a
  // browser that reloads (or reconnects) between the question and its answer arrives blind — and
  // since nothing but an arriving question opens the pane, that dialog becomes unanswerable from
  // the browser. Answers null while the switch is off, like the publisher — except to the chat view.
  app.get("/api/question/:sessionId", async (req, res) => {
    const { sessionId } = req.params;
    if (!SESSION_ID_RE.test(sessionId)) return res.status(400).json({ error: "invalid sessionId" });
    if (!questionsServed(req, deps)) return res.json({ question: null } satisfies OpenQuestionResponse);
    // `dialogPending` is what lets a client tell two things that both read "blocked" apart: a
    // dialog the session is stuck on, and Claude Code's idle nudge (`idle_prompt`), which raises the
    // same flag and asks nothing. Omitted where the host cannot say, never guessed.
    //
    // `idleNudge` says which of the two "not a dialog" cases it is. No dialog pending does NOT mean
    // idle: after a dialog is answered the turn resumes, and the flag that read "blocked" may stay
    // set through it. Only the nudge itself means nothing is running.
    const startup = deps.atStartupScreen?.(sessionId) === true;
    const dialogPending = startup || (await deps.permissionPending?.(sessionId));
    const idleNudge = deps.idleNudge?.(sessionId);
    const question = openQuestionOf(await deps.stores.toolCallsStore.get(sessionId), sessionId);
    const started = deps.started?.(sessionId);
    const response: OpenQuestionResponse = {
      question,
      ...(dialogPending === undefined ? {} : { dialogPending }),
      ...(idleNudge === undefined ? {} : { idleNudge }),
      ...(started === undefined ? {} : { started }),
      ...(startup ? { startup } : {}),
    };
    res.json(response);
  });

  // Replay a session's stored toolResults so the panel can render them when the
  // user (re)selects that session. Loads from disk (~/.mulmoterminal/toolresults) on
  // first access so the views survive a reboot.
  app.get("/api/agent/toolResults/:sessionId", async (req, res) => {
    const { sessionId } = req.params;
    if (!SESSION_ID_RE.test(sessionId)) return res.status(400).json({ error: "invalid sessionId" });
    res.json({ sessionId, toolResults: await deps.stores.toolResultsStore.get(sessionId) });
  });

  // The GUI plugin tools, for the tools pane's "Available Tools" list. The full set claude
  // can call — built-ins, other MCP — is not enumerable server-side; those still show up in
  // the tool-call history below.
  //
  // `?sessionId=` narrows it to what THAT session actually has. It is no longer the same for
  // every session: a grid cell reaches the GUI tools through one URL per group, registered in
  // the user's own per-folder MCP config, so two cells can differ. Without the parameter the
  // answer stays the whole set (the single view, which carries every tool).
  app.get("/api/tools", async (req, res) => {
    const sessionId = typeof req.query.sessionId === "string" ? req.query.sessionId : null;
    // With no session there is no history to describe either, so the flag stays false rather than
    // disclaiming a pane that is showing nobody's history.
    if (sessionId === null || !SESSION_ID_RE.test(sessionId)) return res.json({ tools: deps.toolSummaries, guiOnlyHistory: false });
    // Both sets are persisted and hydrated at boot; asked before either resolves, a grid cell
    // would read as having nothing and a resumed one as having lost its groups.
    await Promise.all([deps.sessionToolGroupsHydrated, deps.devTerminalSessionsHydrated, deps.allToolsSessionsHydrated, deps.guiGroupRestrictionsHydrated]);
    const groups = deps.sessionToolGroups(sessionId);
    const isGrid = deps.isGridSession(sessionId);
    const hasAllTools = deps.hasAllGuiTools(sessionId);
    const tools = narrowedTools(deps.toolSummaries, groups, isGrid, hasAllTools, deps.guiGroupRestriction(sessionId));
    res.json({ tools, groups, guiOnlyHistory: deps.guiOnlyHistory(sessionId) });
  });

  // Replay a session's tool-call history — every tool for claude (its Pre/PostToolUse hooks),
  // the GUI tools alone for codex / agy (the broker; they have no hooks) — so the tools pane
  // can render it when the user (re)selects that session. Loads
  // from disk (~/.mulmoterminal/toolcalls) on first access so it survives a reboot.
  app.get("/api/tool-calls/:sessionId", async (req, res) => {
    const { sessionId } = req.params;
    if (!SESSION_ID_RE.test(sessionId)) return res.status(400).json({ error: "invalid sessionId" });
    res.json({ sessionId, toolCalls: await deps.stores.toolCallsStore.get(sessionId) });
  });
}

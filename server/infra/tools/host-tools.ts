// Host tools: built-in GUI-protocol tools whose execute lives in the main server
// (server/index.ts) rather than in a plugin module, because they need server
// internals the plugin sandbox doesn't expose — e.g. the live PTY table. The
// registry owns only their DEFINITIONS, so the MCP broker lists them and they're
// auto-allowed (allowedToolNames); index.ts mounts their dispatch route itself,
// before plugins-registry's catch-all /api/plugin/:toolName.
import type { ToolDefinition } from "gui-chat-protocol";
import { MANAGE_ACCOUNTING } from "./accounting-tool.js";
import { MANAGE_COLLECTION } from "./collection-tool.js";
import { MANAGE_SHARED_APP } from "./shared-app-tool.js";
import { USE_SHARED_APP } from "./use-shared-app-tool.js";
import { RENDER_SHAPE_SCRIPT } from "./shapescript-render-tool.js";
import { EXPORT_SHAPE_SCRIPT_USDZ } from "./shapescript-usdz-tool.js";
import { EXPORT_SHAPE_SCRIPT_STL } from "./shapescript-stl-tool.js";
import { MANAGE_SHAPE_SCRIPT } from "./shapescript-manage-tool.js";
import { ASK_USER } from "./ask-user-tool.js";
import { REQUEST_CHECK, SHOW_IN_PANE } from "./pane-tools.js";
import { SEND_TO_SESSION, WAIT_FOR_SESSION_REPLY } from "./session-ask-tools.js";
import { REVIEW_SETTINGS } from "./review-settings-tool.js";
import { END_REVIEW, REQUEST_REVIEW } from "./review-loop-tools.js";
import { CLOSE_ISSUE_SESSION, MANAGE_ISSUE_QUEUE, START_ISSUE_SESSION } from "./issue-session-tool.js";
import { IMPORT_DATA } from "./import-data-tool.js";
import { TERMINAL_AGENTS } from "../../../common/sessionAgent.js";

// Mirrors MulmoClaude's spawnBackgroundChat signature (message/role/hidden) so the
// tool is a drop-in from the model's point of view — but the implementation is
// completely different: instead of starting an SDK chat, it spawns a brand-new
// interactive Claude terminal session on the server, seeded with `message`, that
// the user can open from the sidebar. `role` is accepted for signature parity but
// ignored (MulmoTerminal has no roles). `hidden:true` marks the session a background
// worker: it still lists in the sidebar but never renders bold/unread when it
// finishes (so a background helper doesn't pull the user's attention).
// `agent` is a deliberate divergence: MulmoClaude hosts one agent, this host seven, and a
// reviewer on another agent is what sendToSession / waitForSessionReply are for (#3404).
// So are `notify` and `reveal`: MulmoClaude has no grid of cells to keep still or to alert from,
// and they are here for a coordinator that watches the sessions it starts (#4046).
export const SPAWN_BACKGROUND_CHAT: ToolDefinition = {
  type: "function",
  name: "spawnBackgroundChat",
  description:
    "Launch a separate, parallel chat session that runs its own agent turn concurrently with this conversation, then returns immediately (fire-and-forget). Use it to do work off the critical path — e.g. pre-generate an artifact the user will need soon — without blocking the current turn. Returns the new session's chatId.",
  prompt:
    "Use `spawnBackgroundChat` to run work in parallel with the current conversation instead of making the user wait for it inline. " +
    "The `message` must be fully self-contained — the spawned session shares NONE of this chat's context — and should state exactly what to produce and where to write it. " +
    "It returns right away with a `chatId`; it does NOT wait for the spawned session to finish. The new session appears in the sidebar and the user can open it at any time.",
  parameters: {
    type: "object",
    properties: {
      message: {
        type: "string",
        description:
          "The first user turn for the spawned session — a complete, self-contained instruction, since the worker shares none of this conversation's context.",
      },
      role: {
        type: "string",
        description: "Role id the spawned session runs in. (Accepted for compatibility; currently ignored.)",
      },
      hidden: {
        type: "boolean",
        description:
          "true keeps the session behind the sidebar's Background filter and never marks it unread. false (the usual choice) gives it a grid cell the user sees.",
      },
      notify: {
        type: "boolean",
        description:
          "false when you will watch the session yourself (e.g. with waitForSessionReply): its finished turns then play no sound and send no phone push. Its alerts for being blocked on a permission or a question are left as they are, for an agent that reports them. Default true.",
      },
      reveal: {
        type: "boolean",
        description:
          "false to add the session's grid cell without moving the user's view to it: the cell they have enlarged, or the grid page they are on, stays on screen. Default true. Ignored with hidden: true, which has no cell.",
      },
      agent: {
        type: "string",
        enum: [...TERMINAL_AGENTS],
        description: "Which agent CLI runs the session (default claude). A session you start can be talked to with sendToSession and waitForSessionReply.",
      },
    },
    required: ["message", "role", "hidden"],
  },
};

// manageAccounting is a host tool (not a plugins.json package): the accounting
// package ships only the Vue View + the Express router, so the tool definition lives
// here and its dispatch route (server/index.ts) passes through to POST /api/accounting.
// manageCollection is the shared collection data plane from
// @mulmoclaude/core/collection/server, bound in collection-tool.ts; its dispatch
// route calls the engine handler in-process.
// manageSharedApp is MulmoTerminal's OWN — the deploy/publish/unpublish operations on a shared
// app, which core deliberately does not have (see shared-app-tool.ts). useSharedApp is its other
// half: taking part in an app somebody ELSE published, as the signed-in person, with no repository
// involved at all (see use-shared-app-tool.ts).
// renderShapeScript is a host tool for the same reason manageCollection is: its
// execute needs server internals a plugin is not handed (the workspace artifacts
// root). The tool's model-facing contract comes from
// @gui-chat-plugin/shapescript/render — see shapescript-render-tool.ts.
// exportShapeScriptUsdz likewise: same artifacts root, same `path` routing, and the
// whole tool from @gui-chat-plugin/shapescript — see shapescript-usdz-tool.ts.
// exportShapeScriptStl is the same shape for a printable STL (watertight, through
// manifold, with a printability report) — see shapescript-stl-tool.ts.
// manageShapeScript too, plus the remote-host session it reaches the gallery through —
// see shapescript-manage-tool.ts.
export const HOST_TOOL_DEFINITIONS: ToolDefinition[] = [
  SPAWN_BACKGROUND_CHAT,
  MANAGE_ACCOUNTING,
  MANAGE_COLLECTION,
  MANAGE_SHARED_APP,
  USE_SHARED_APP,
  RENDER_SHAPE_SCRIPT,
  EXPORT_SHAPE_SCRIPT_USDZ,
  EXPORT_SHAPE_SCRIPT_STL,
  MANAGE_SHAPE_SCRIPT,
  SHOW_IN_PANE,
  REQUEST_CHECK,
  ASK_USER,
  SEND_TO_SESSION,
  WAIT_FOR_SESSION_REPLY,
  REVIEW_SETTINGS,
  REQUEST_REVIEW,
  END_REVIEW,
  START_ISSUE_SESSION,
  CLOSE_ISSUE_SESSION,
  MANAGE_ISSUE_QUEUE,
  IMPORT_DATA,
];

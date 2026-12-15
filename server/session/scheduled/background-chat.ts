// What a spawnBackgroundChat request asks for. Split from the route (#548) because the
// two rules below are policy, not plumbing, and the route is otherwise just a uuid, a
// spawn and a response.
//
// The agent tool calls this, so the body is whatever a model produced — every field is
// treated as absent unless it is exactly what we accept.
import { asTerminalAgent, type TerminalAgent } from "../../../common/sessionAgent.js";
import { isRecord } from "../../../common/isRecord.js";
import { isSafeSlug } from "@mulmoclaude/core/collection";
import { isToolGroup, TOOL_GROUPS, type ToolGroup } from "../../../common/toolGroups.js";

export interface BackgroundChatRequest {
  agent: TerminalAgent;
  /** Type the text into the input box for the user to review, instead of running it. */
  draft: boolean;
  /** The draft is kept by the page that asked, in the message box of the session's chat, and
   *  nothing is typed into the terminal. Only with `draft`, and only where there is a draft path
   *  at all (claude): the office shows this session as a chat, which covers the terminal's input
   *  box, so a draft typed there would wait where nobody can see it. */
  draftInChat: boolean;
  /** Keep the session out of the sidebar. */
  hidden: boolean;
  /** False when whoever started it watches it, so its finished turns raise no sound or push (#4046).
   *  Waiting alerts are left as they are (common/quietNotify.ts). */
  notify: boolean;
  /** False to add the session's cell without moving the user's view to it (#4046): the enlarged
   *  cell and the grid's page stay as they are. */
  reveal: boolean;
  message: string;
  /** The project the chat belongs to, as the opaque id the collection surface uses, or null for
   *  the shared workspace.
   *
   *  A collection action seeds its prompt with THAT collection's `<collection_paths>`, so a chat
   *  spawned in the workspace for a project's collection is handed paths for a directory it is
   *  not standing in — which reads as a broken template rather than as a wrong cwd. The id is
   *  resolved against the server's own list of known directories; it is never a path. */
  project: string | null;
  /** The collection this chat was started FROM, as its slug, or null when it was not started from
   *  one (#2020). A NAME, never display text: the server resolves it against the collections the
   *  project actually has, and what a cell wears comes from that resolution rather than from
   *  anything the caller sent. A slug naming nothing is therefore harmless — it records nothing. */
  collection: string | null;
  /** The GUI tool groups the session may use (#3033), or null for every GUI tool. `[]` is no GUI
   *  tool at all. claude, codex and copilot only: the parser refuses it for any other agent. */
  guiGroups: readonly ToolGroup[] | null;
}

/** The agents handed their GUI MCP per spawn, so one session can be limited without touching its
 *  neighbours. agy / grok / cursor / muse read their groups from a file every session in the
 *  directory shares. */
const GUI_GROUP_AGENTS: readonly TerminalAgent[] = ["claude", "codex", "copilot"];

/** `guiGroups` as asked for: absent is null (unrestricted), and anything that is not a list of
 *  known groups is a refusal rather than "absent" — falling back would hand out every tool to a
 *  caller that asked for fewer. */
function parseGuiGroups(value: unknown): { ok: true; groups: readonly ToolGroup[] | null } | { ok: false } {
  if (value === undefined || value === null) return { ok: true, groups: null };
  if (!Array.isArray(value) || !value.every(isToolGroup)) return { ok: false };
  return { ok: true, groups: [...new Set(value)] };
}

/** The request, or the message to answer with when it cannot be served. */
export function parseBackgroundChat(body: unknown): { ok: true; request: BackgroundChatRequest } | { ok: false; message: string } {
  const record: Record<string, unknown> = isRecord(body) ? body : {};
  const message = typeof record.message === "string" ? record.message.trim() : "";
  if (!message) return { ok: false, message: "spawnBackgroundChat: `message` is required (non-empty string)." };
  const guiGroups = parseGuiGroups(record.guiGroups);
  if (!guiGroups.ok) return { ok: false, message: `spawnBackgroundChat: \`guiGroups\` must be a list of tool groups (${TOOL_GROUPS.join(", ")}).` };
  // Anything unrecognised is claude, the default — the same rule the UI's remembered
  // toggle reads by, so a model naming an agent we don't host gets a session rather
  // than an error about a field it half-guessed.
  const agent = asTerminalAgent(record.agent);
  if (guiGroups.groups !== null && !GUI_GROUP_AGENTS.includes(agent))
    return { ok: false, message: `spawnBackgroundChat: \`guiGroups\` is supported for ${GUI_GROUP_AGENTS.join(", ")} only, not ${agent}.` };
  return {
    ok: true,
    request: {
      agent,
      draft: record.draft === true,
      draftInChat: record.draft === true && record.draftInChat === true && agent === "claude",
      hidden: record.hidden === true,
      notify: record.notify !== false,
      reveal: record.reveal !== false,
      message,
      project: typeof record.project === "string" && record.project.length > 0 ? record.project : null,
      // Shape only. Whether it names a real collection is the resolver's question, and it has to
      // be — the answer depends on the project the spawn lands in, which is decided after this.
      collection: typeof record.collection === "string" && isSafeSlug(record.collection) ? record.collection : null,
      guiGroups: guiGroups.groups,
    },
  };
}

export type SpawnMode =
  "claude-draft" | "claude-chat-draft" | "claude-run" | "codex-run" | "antigravity-run" | "grok-run" | "muse-run" | "copilot-run" | "cursor-run";

/** How the seed reaches the agent. Only claude has an editable-draft path — the others have no
 *  stable TUI ready-marker to type against — so their seed always auto-runs, and asking for a
 *  draft there gets a run rather than nothing.
 *
 *  A Record over the agents, so hosting a new one fails to compile here rather than falling
 *  through to a claude spawn under its name. */
const RUN_MODE: Record<TerminalAgent, SpawnMode> = {
  claude: "claude-run",
  codex: "codex-run",
  antigravity: "antigravity-run",
  grok: "grok-run",
  muse: "muse-run",
  copilot: "copilot-run",
  cursor: "cursor-run",
};

export function spawnModeFor(agent: TerminalAgent, draft: boolean, draftInChat = false): SpawnMode {
  if (agent !== "claude" || !draft) return RUN_MODE[agent];
  return draftInChat ? "claude-chat-draft" : "claude-draft";
}

/** What the agent tool is told it did. The wording differs because the outcomes differ:
 *  a draft waits for the user, a run is already working. */
export function backgroundChatMessage(agent: TerminalAgent, draft: boolean, sessionId: string, draftInChat = false): string {
  if (agent !== "claude") return `Spawned a new ${agent} session (chatId ${sessionId}) auto-running the prompt.`;
  if (draft && draftInChat) return `Opened a new chat (chatId ${sessionId}). The text is with the page that asked, for the user to review and send.`;
  if (draft) return `Opened a new terminal session (chatId ${sessionId}) with the text prefilled in the input for the user to review and send.`;
  return `Spawned a new terminal session (chatId ${sessionId}). It runs in parallel; the user can open it from the sidebar.`;
}

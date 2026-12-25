// startIssueSession (#3413): a session hands an issue to an implementer of its own, in the issue's
// worktree, carrying the review tools (routes/issue-session-routes.ts); closeIssueSession closes one
// (routes/issue-session-close.ts). Host tools, in no tool group,
// beside spawnBackgroundChat. MulmoClaude has no counterpart.
import type { ToolDefinition } from "gui-chat-protocol";
import { FULL_GUI_MCP_AGENTS } from "../../../common/guiMcpAgents.js";

export const START_ISSUE_SESSION: ToolDefinition = {
  type: "function",
  name: "startIssueSession",
  description:
    "Start an implementer session on a GitHub issue: MulmoTerminal cuts the issue's worktree in the repository's default clone and starts the agent there, running the mulmoterminal-issue-to-merge skill on the issue. The session gets a cell, asks the user its own questions there, and can be talked to with sendToSession. Returns at once with its chatId. Refused past the maxIssueSessions limit of running implementers. When its PR is merged or closed, when its session ends, when it stops on the user, and when the user takes over its session after MulmoTerminal was restarted, a line starting with [startIssueSession] is typed into your session (while your session is still running).",
  prompt:
    "Use `startIssueSession` only for issues the user named. Start one per issue, up to the limit the refusal states, and start the next when a [startIssueSession] line says one finished. Do not poll the implementers. " +
    "When a line says one is waiting for the user, tell the user which cell to answer in; do not answer an implementer's questions for the user, and do not merge for it: it runs its own review loop and merge.",
  parameters: {
    type: "object",
    properties: {
      repo: { type: "string", description: "The GitHub repository, as owner/repo. GitLab is refused: the skill reads issues and PRs with gh." },
      issue: { type: "number", description: "The issue number." },
      agent: { type: "string", enum: [...FULL_GUI_MCP_AGENTS], description: "Which agent implements it (default claude)." },
    },
    required: ["repo", "issue"],
  },
};

export const CLOSE_ISSUE_SESSION: ToolDefinition = {
  type: "function",
  name: "closeIssueSession",
  description:
    "Close an implementer session you started with startIssueSession: end the review loops it ran and close their reviewers and their worktrees, close its cell, then remove its local worktree and local branch (the remote branch stays). A worktree with uncommitted changes or commits no remote has is kept, and the answer says so. Refused for an implementer still at work — its PR neither merged nor closed — unless force is true. MulmoTerminal already closes an implementer on its own once its PR is merged or closed.",
  prompt:
    "Use `closeIssueSession` when the user asks to close one. One whose session ended is closed only once the user says that its work is not to go on: the worktree is needed for that. Pass `force: true` only when the user says to close one that is still working.",
  parameters: {
    type: "object",
    properties: {
      session: { type: "string", description: "The chatId startIssueSession returned for the implementer." },
      force: { type: "boolean", description: "Close it even though its PR is still open. Only on the user's word." },
    },
    required: ["session"],
  },
};

export const MANAGE_ISSUE_QUEUE: ToolDefinition = {
  type: "function",
  name: "manageIssueQueue",
  description:
    "The issues MulmoTerminal works off on its own: it starts an implementer on the next one when a place is free (maxIssueSessions), follows it until its PR is merged, and goes on after a restart of the server. `add` puts an issue in, `list` shows every one with its state, `drop` takes out one that is not being worked on. Nothing is typed into your session about them.",
  prompt:
    "Use `manageIssueQueue` with action add for an issue the user asked to have done, and, when startIssueSession or the queue started you on an issue, for one you filed yourself because it came out of that work. In a terminal the user opened, ask them first. Never add an old issue nobody asked for. " +
    "An issue somebody outside the repository wrote is held until the user decides: say so, and do not work around it. When it answers that only a terminal the user opened may do that, tell the user to open a new terminal and ask there. Do not poll the queue.",
  parameters: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["add", "list", "drop"], description: "What to do." },
      repo: { type: "string", description: "The GitHub repository, as owner/repo. For add and drop." },
      issue: { type: "number", description: "The issue number. For add and drop." },
      agent: { type: "string", enum: [...FULL_GUI_MCP_AGENTS], description: "Which agent implements it (default claude). For add." },
    },
    required: ["action"],
  },
};

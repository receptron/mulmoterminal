// Which conversation an implementer left, and what runs it now (#4308): asked before the user opens it, since attaching to one
// that is not there starts an empty one in its place, and to one that runs under another session starts a second agent on it.
import { stat } from "node:fs/promises";
import { isRecord } from "../../../common/isRecord.js";
import type { FullGuiMcpAgent } from "../../../common/guiMcpAgents.js";
import type { ImplementerConversation, IssueRun } from "../../../common/issueQueue.js";
import { certainCopilotSessionsForCwd } from "../../agents/copilot/copilot-sessions.js";
import { tmuxAttachedCountsAsync } from "../../infra/process/tmux.js";
import { runningKeyOf, sessionAttached, survivorSnapshot } from "../dir-session.js";
import { codexRollouts } from "../registry.js";
import { codexRolloutExistsAnywhere } from "../session-home.js";
import { sessionExistsOnDisk } from "../session-reads.js";
import { transcriptIdOf } from "../transcript/cleared-transcripts.js";
import { conversationSessionKeys } from "./agent-conversations.js";

type Asked = Pick<IssueRun, "session" | "worktree">;

export interface ConversationReads {
  /** What it goes on as when nothing runs it; null when there is none to go on with. */
  kept: (agent: FullGuiMcpAgent, of: Asked) => Promise<string | null>;
  /** Every session that has that conversation. */
  sessionsOf: (conversation: string) => readonly string[];
  running: ReadonlySet<string>;
  isAttached: (session: string) => boolean;
  isThere: (worktree: string) => Promise<boolean>;
}

export async function conversationOf(agent: FullGuiMcpAgent, of: Asked, reads: ConversationReads): Promise<ImplementerConversation> {
  const kept = await reads.kept(agent, of);
  const keys = [of.session, ...(kept === null ? [] : [kept, ...reads.sessionsOf(kept)])];
  // One somebody looks at counts as running too: tmux may have been asked for the one before the other.
  const id = keys.find(reads.isAttached) ?? runningKeyOf(keys, reads.running);
  if (id !== null) return { state: "open", id, isAttached: reads.isAttached(id) };
  if (!(await reads.isThere(of.worktree))) return { state: "gone" };
  return kept === null ? { state: "missing" } : { state: "open", id: kept, isAttached: false };
}

const KEPT: Record<FullGuiMcpAgent, (of: Asked) => Promise<string | null>> = {
  claude: async ({ session, worktree }) => {
    const id = transcriptIdOf(session);
    return id !== null && sessionExistsOnDisk(id, worktree) ? id : null;
  },
  codex: async ({ session }) => {
    const id = codexRollouts.get(session)?.conversationId ?? session;
    return codexRolloutExistsAnywhere(id) ? id : null;
  },
  copilot: async ({ session, worktree }) => ((await certainCopilotSessionsForCwd(worktree)).some(({ id }) => id === session) ? session : null),
};

async function isThere(worktree: string): Promise<boolean> {
  try {
    return (await stat(worktree)).isDirectory();
  } catch (err) {
    if (isRecord(err) && err.code === "ENOENT") return false;
    throw err;
  }
}

export async function conversationOnHost(agent: FullGuiMcpAgent, of: Asked): Promise<ImplementerConversation> {
  const running = await survivorSnapshot();
  const tmuxCounts = await tmuxAttachedCountsAsync();
  const sessionsOf = conversationSessionKeys(codexRollouts.values());
  return conversationOf(agent, of, {
    kept: (which, asked) => KEPT[which](asked),
    sessionsOf: (conversation) => sessionsOf.get(conversation) ?? [],
    running,
    isAttached: (session) => sessionAttached(session, tmuxCounts),
    isThere,
  });
}

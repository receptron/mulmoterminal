// The conversation that a session started here had, for a start that goes on with it (#4308).
import type { TerminalAgent } from "../../../common/sessionAgent.js";
import { codexRolloutExists } from "../../agents/codex/codex-sessions.js";
import { codexRollouts, codexRolloutsHydrated } from "../registry.js";
import { codexSessionRoot } from "../session-home.js";
import { sessionExistsOnDisk } from "../session-reads.js";
import { transcriptIdOf } from "../transcript/cleared-transcripts.js";

/** Copilot resumes by the session's own id whenever it has one, so there is nothing to name. */
export async function conversationOf(agent: TerminalAgent, sessionId: string, cwd: string): Promise<string | null> {
  if (agent === "claude") {
    const transcript = transcriptIdOf(sessionId);
    if (transcript !== null && sessionExistsOnDisk(transcript, cwd)) return transcript;
    // Claude takes the id of a conversation on disk for no new one, and the old one was cleared.
    if (sessionExistsOnDisk(sessionId, cwd)) throw new Error(`the conversation of session ${sessionId} was cleared, so it cannot be gone on with`);
    return null;
  }
  if (agent !== "codex") return null;
  await codexRolloutsHydrated;
  const rollout = codexRollouts.get(sessionId)?.conversationId;
  return rollout !== undefined && codexRolloutExists(codexSessionRoot(sessionId), rollout) ? rollout : null;
}

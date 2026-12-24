// The one set of MulmoOffice documents this server keeps (documents.ts).
import { stat } from "node:fs/promises";
import path from "node:path";
import { CLAUDE_CWD, MULMOTERMINAL_HOME } from "../config/env.js";
import { activity } from "../session/registry.js";
import { isPresumedIdle } from "../session/activity/presumed-idle.js";
import { cwdForSession } from "../session/session-cwd.js";
import { claudeTranscriptFile } from "../session/session-home.js";
import { claudeCurrentTurnReply } from "../session/session-reads.js";
import { transcriptIdOf } from "../session/transcript/cleared-transcripts.js";
import type { OfficeConversationFacts } from "../../common/officeDocuments.js";
import { createOfficeDocuments } from "./documents.js";
import { createDocumentStore } from "./documentStore.js";
import type { DocCard } from "./documentRecord.js";

/** How a card is put in a session's pane. The routes say, once they are mounted with the stores a
 *  card is kept in; until then there is no pane to put one in. */
let presenter: ((sessionId: string, card: DocCard) => void) | null = null;
export function setOfficePresenter(show: (sessionId: string, card: DocCard) => void): void {
  presenter = show;
}

/** When `sessionId`'s conversation was last written and how much, when it is a Claude conversation
 *  of `workspace`. Null for one nothing was written in, and for one that ran anywhere else: a cell
 *  in another directory can present a file under the workspace's artifacts and so be about a
 *  document, but the office resumes a conversation in the workspace, where that one has no
 *  transcript — it would come back as an empty conversation under the old one's id. */
export async function writtenInWorkspace(
  sessionId: string,
  workspace: string,
  cwdOf: (sessionId: string) => string = cwdForSession,
): Promise<OfficeConversationFacts | null> {
  if (path.resolve(cwdOf(sessionId)) !== path.resolve(workspace)) return null;
  const transcriptId = transcriptIdOf(sessionId);
  if (transcriptId === null) return null;
  const file = await stat(claudeTranscriptFile(workspace, transcriptId)).catch(() => null);
  return file ? { at: file.mtimeMs, bytes: file.size } : null;
}

export const officeDocuments = createOfficeDocuments({
  store: createDocumentStore(path.join(MULMOTERMINAL_HOME, "office-documents")),
  workspace: CLAUDE_CWD,
  showCard: (sessionId, card) => presenter?.(sessionId, card),
  working: (sessionId) => activity.get(sessionId)?.working === true,
  presumedIdle: isPresumedIdle,
  written: (sessionId) => writtenInWorkspace(sessionId, CLAUDE_CWD),
  replyOf: async (sessionId) => {
    // The conversation's own id, which is not the session's after a /clear.
    const transcriptId = transcriptIdOf(sessionId);
    return transcriptId === null ? null : claudeCurrentTurnReply(cwdForSession(sessionId), transcriptId);
  },
});

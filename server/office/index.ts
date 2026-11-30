// The one set of MulmoOffice documents this server keeps (documents.ts).
import path from "node:path";
import { CLAUDE_CWD, MULMOTERMINAL_HOME } from "../config/env.js";
import { activity } from "../session/registry.js";
import { cwdForSession } from "../session/session-cwd.js";
import { claudeCurrentTurnReply } from "../session/session-reads.js";
import { transcriptIdOf } from "../session/transcript/cleared-transcripts.js";
import { createOfficeDocuments } from "./documents.js";
import { createDocumentStore } from "./documentStore.js";

export const officeDocuments = createOfficeDocuments({
  store: createDocumentStore(path.join(MULMOTERMINAL_HOME, "office-documents")),
  workspace: CLAUDE_CWD,
  working: (sessionId) => activity.get(sessionId)?.working === true,
  replyOf: async (sessionId) => {
    // The conversation's own id, which is not the session's after a /clear.
    const transcriptId = transcriptIdOf(sessionId);
    return transcriptId === null ? null : claudeCurrentTurnReply(cwdForSession(sessionId), transcriptId);
  },
});

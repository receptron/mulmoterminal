import { officeDocuments } from "../office/index.js";
import { resetOfficeIntro } from "../office/officeSessions.js";
import { dropQuestionOfLeftConversation } from "../session/asked/asked-on-host.js";
import type { HookDeps } from "./hook-routes.js";

/** What MulmoOffice's documents and the asked questions hear from a session's hooks, beside whoever else asked to hear. */
export function conversationHooks(alsoOnTurnEnded?: HookDeps["onTurnEnded"]) {
  return {
    onConversationChanged: (sessionId: string) => {
      dropQuestionOfLeftConversation(sessionId);
      resetOfficeIntro(sessionId);
      officeDocuments.noteConversationChanged(sessionId).catch((err: unknown) => console.warn("[office] recording a changed conversation failed:", err));
    },
    onTurnEnded: (sessionId: string, reply?: string) => {
      alsoOnTurnEnded?.(sessionId);
      officeDocuments.noteTurnEnded(sessionId, reply).catch((err: unknown) => console.warn("[office] recording a turn's end failed:", err));
    },
  };
}

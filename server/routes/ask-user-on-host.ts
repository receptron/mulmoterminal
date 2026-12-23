import { waitingOnPermission } from "./issueSessionWatch.js";
import type { AskUserRouteDeps } from "./ask-user-routes.js";
import { atStartupScreen } from "../session/agent-startup.js";
import { askedQuestions } from "../session/asked/asked-on-host.js";
import { typeAnswer } from "../session/asked/type-answer.js";
import { lastHookEvent, ptys } from "../session/registry.js";
import { sendChatToSession } from "../session/session-input.js";

/** askUser's routes on this server's own sessions (#4229). An answer is typed as the chat types a message. */
export function askUserDeps(
  { publish, isAllowedOrigin }: Pick<AskUserRouteDeps, "publish" | "isAllowedOrigin">,
  openQuestion: (session: string) => Promise<unknown>,
): AskUserRouteDeps {
  const typing = {
    sendChat: sendChatToSession,
    isLive: (session: string) => ptys.has(session),
    // The lookup first: it may read the disk, and a permission asked for meanwhile is then seen.
    blocked: async (session: string) => (await openQuestion(session)) !== null || waitingOnPermission(lastHookEvent.get(session)) || atStartupScreen(session),
  };
  const takesAnswers = (session: string): boolean => ptys.get(session)?.agent !== "shell";
  return { asked: askedQuestions, takesAnswers, type: (session, text) => typeAnswer(typing, session, text), publish, isAllowedOrigin };
}

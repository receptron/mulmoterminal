import type { AskUserRouteDeps } from "./ask-user-routes.js";
import { atStartupScreen } from "../session/agent-startup.js";
import { askedQuestions } from "../session/asked/asked-on-host.js";
import { typeAnswer, type TypeAnswerDeps } from "../session/asked/type-answer.js";
import { standingDialogs } from "../session/overview/observeSessions.js";
import { visibleScreenText } from "../session/permissionPane.js";
import { activity, ptys } from "../session/registry.js";
import { sendChatToSession } from "../session/session-input.js";

/** How an answer reaches a session of this server: as the chat types a message. */
export const typingOnHost = (
  sendChat: TypeAnswerDeps["sendChat"] = sendChatToSession,
  screenOf: (session: string) => Promise<string | null> = visibleScreenText,
): TypeAnswerDeps => ({
  sendChat,
  recipient(session) {
    const entry = ptys.get(session);
    return entry && entry.agent !== "shell" ? entry : null;
  },
  // The dialogs as the Overview shows them, so it never says that one waits while an answer is typed into it.
  blocked: async (session) => (await standingDialogs(session, screenOf)).length > 0 || atStartupScreen(session),
});

/** An agent runs there. One a restart left in tmux has no terminal here yet, and is known by its turns. */
export const takesAnswersOnHost = (session: string): boolean => {
  const entry = ptys.get(session);
  return entry ? entry.agent !== "shell" : activity.has(session);
};

/** askUser's routes on this server's own sessions (#4229). */
export function askUserDeps({ publish, isAllowedOrigin }: Pick<AskUserRouteDeps, "publish" | "isAllowedOrigin">): AskUserRouteDeps {
  const typing = typingOnHost();
  return { asked: askedQuestions, takesAnswers: takesAnswersOnHost, type: (session, text) => typeAnswer(typing, session, text), publish, isAllowedOrigin };
}

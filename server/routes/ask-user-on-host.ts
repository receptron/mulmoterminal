import type { AskUserRouteDeps } from "./ask-user-routes.js";
import { atStartupScreen } from "../session/agent-startup.js";
import { askedQuestions } from "../session/asked/asked-on-host.js";
import { typingInto, type TypeAnswerDeps } from "../session/asked/type-answer.js";
import { standingDialogs } from "../session/overview/observeSessions.js";
import { onlyPaneTakesKeys, visibleScreenText } from "../session/permissionPane.js";
import { activity, ptys } from "../session/registry.js";
import { tmuxHasSession } from "../infra/process/tmux.js";
import { sendChatToSession } from "../session/session-input.js";

// In copy-mode tmux takes the keys, and in a terminal the user has split they may go to a shell; the write succeeds in both.
const reachesAgent = (session: string): boolean => !ptys.get(session)?.tmux || onlyPaneTakesKeys(session);

/** How an answer reaches a session of this server: as the chat types a message. */
export const typingOnHost = (
  sendChat: TypeAnswerDeps["sendChat"] = sendChatToSession,
  screenOf: (session: string) => Promise<string | null> = visibleScreenText,
  takesKeys: (session: string) => boolean = reachesAgent,
): TypeAnswerDeps => ({
  sendChat,
  recipient(session) {
    const entry = ptys.get(session);
    return entry && entry.agent !== "shell" ? entry : null;
  },
  // The dialogs as the Overview shows them, so it never says that one waits while an answer is typed into it.
  blocked: async (session) => (await standingDialogs(session, screenOf)).length > 0 || atStartupScreen(session) || !takesKeys(session),
});

/** An agent runs there. One a restart left in tmux has no terminal here yet, and is known by its turns, which are also
 *  remembered of a session that has ended. */
export const takesAnswersOnHost = (session: string, isHeld: (session: string) => boolean = tmuxHasSession): boolean => {
  const entry = ptys.get(session);
  return entry ? entry.agent !== "shell" : activity.has(session) && isHeld(session);
};

/** askUser's routes on this server's own sessions (#4229). */
export function askUserDeps({ publish, isAllowedOrigin }: Pick<AskUserRouteDeps, "publish" | "isAllowedOrigin">): AskUserRouteDeps {
  const typing = typingOnHost();
  return {
    asked: askedQuestions,
    takesAnswers: (session) => takesAnswersOnHost(session),
    typingInto: (session) => typingInto(typing, session),
    publish,
    isAllowedOrigin,
  };
}

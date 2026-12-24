import type { AskUserRouteDeps } from "./ask-user-routes.js";
import { SUBMIT_DELAY_MS } from "../backends/remoteHost/terminalInput.js";
import { mayBeAtStartup } from "../session/startup-over.js";
import { openDialogsOf } from "../session/activity/dialog-record.js";
import { askedQuestions, conversationOf } from "../session/asked/asked-on-host.js";
import { typingInto, type TypeAnswerDeps } from "../session/asked/type-answer.js";
import { standingDialogs } from "../session/overview/standingDialogs.js";
import { agentTakesKeys, agentScreenText } from "../session/permissionPane.js";
import { isTerminalOpen } from "../session/pty/terminal-open.js";
import { activity, ptys } from "../session/registry.js";
import { tmuxHasSessionAsync, tmuxStartedHere } from "../infra/process/tmux.js";
import { sendAnswerToSession } from "../session/session-input.js";
import { writeCount } from "../session/write-to-session.js";

// In copy-mode tmux takes the keys, and in a terminal the user has split they may go to a shell; the write succeeds in both.
// An agent another server started tells that one of its dialogs and conversations, and nothing here would know of them.
const reachesAgent = (session: string): boolean => !ptys.get(session)?.tmux || (tmuxStartedHere(session) && agentTakesKeys(session));

/** How an answer reaches a session of this server: as the chat types a message. */
export const typingOnHost = (
  sendChat: TypeAnswerDeps["sendChat"] = sendAnswerToSession,
  screenOf: (session: string) => Promise<string | null> = agentScreenText,
  takesKeys: (session: string) => boolean = reachesAgent,
): TypeAnswerDeps => ({
  sendChat,
  writes: writeCount,
  conversation: conversationOf,
  written: () => new Promise((resolve) => setTimeout(() => setImmediate(resolve), SUBMIT_DELAY_MS)),
  recipient(session) {
    const entry = ptys.get(session);
    return entry && entry.agent !== "shell" && isTerminalOpen(entry.term) ? entry : null;
  },
  // The dialogs as the Overview shows them, so it never says that one waits while an answer is typed into it.
  async blocked(session) {
    if ((await standingDialogs(session, screenOf)).length > 0) return true;
    const dialogs = openDialogsOf(session);
    if (await mayBeAtStartup(session, screenOf)) return true;
    // One may have opened while the screen was read.
    return openDialogsOf(session) !== dialogs || !takesKeys(session);
  },
});

/** An agent runs there. One a restart left in tmux has no terminal here yet, and is known by its turns, which are also
 *  remembered of a session that has ended. */
export const takesAnswersOnHost = async (session: string, isHeld: (session: string) => Promise<boolean> = tmuxHasSessionAsync): Promise<boolean> => {
  const held = ptys.has(session) || (activity.has(session) && (await isHeld(session)));
  // Looked up after the wait: a terminal may have been attached meanwhile.
  return held && ptys.get(session)?.agent !== "shell";
};

/** askUser's routes on this server's own sessions (#4229). */
export function askUserDeps({ publish, isAllowedOrigin }: Pick<AskUserRouteDeps, "publish" | "isAllowedOrigin">): AskUserRouteDeps {
  const typing = typingOnHost();
  return {
    asked: askedQuestions,
    conversationOf,
    takesAnswers: (session) => takesAnswersOnHost(session),
    typingInto: (session) => typingInto(typing, session),
    publish,
    isAllowedOrigin,
  };
}

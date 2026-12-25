import { BIND_HOST, MULMOTERMINAL_HOME, PORT } from "../../config/env.js";
import { perServerFile, savedJsonFile } from "../../infra/fs/saved-map.js";
import { tmuxHeldIfInstalled } from "../../infra/process/tmux.js";
import { trackPersistQueue } from "../reaping/persist-drain.js";
import { closedSessionsHydrated, isSessionClosed } from "../closed-sessions.js";
import { ptys } from "../registry.js";
import { clearedAtOf } from "../transcript/cleared-transcripts.js";
import { createAskedQuestions } from "./asked-questions.js";
import type { AskedQuestionsFile } from "./asked-store.js";
import { createQuestionForgetter } from "./forget-question.js";

export const askedQuestionsFile = (file: string): AskedQuestionsFile => savedJsonFile(file, "[asked] the saved questions");

/** Which conversation the agent there is in: when it was begun by a `/clear` or a `/resume`, or undefined for the one the
 *  session began with. A fork or a restart goes on with the same one. Claude Code only; no other agent says in time. */
export const conversationOf = clearedAtOf;

/** This server's questions to the user (#4229). */
export const askedQuestions = createAskedQuestions(askedQuestionsFile(perServerFile(MULMOTERMINAL_HOME, "asked-questions", BIND_HOST, PORT)), conversationOf);

const forgetter = createQuestionForgetter({
  forget: askedQuestions.forget,
  heldSessionIds: tmuxHeldIfInstalled,
  isAttached: (session) => ptys.has(session),
});
export const forgetQuestionOf = forgetter.forget;

/** Once at the start, for the closes that could not be confirmed, or were cut short, before this server stopped. */
export const forgetQuestionsOfClosed = (): Promise<void> => closedSessionsHydrated.then(() => forgetter.forgetClosed(askedQuestions.sessions, isSessionClosed));

trackPersistQueue(() => forgetter.idle().then(askedQuestions.idle));

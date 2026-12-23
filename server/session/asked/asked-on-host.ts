import path from "node:path";
import { rename } from "node:fs/promises";
import { BIND_HOST, MULMOTERMINAL_HOME, PORT } from "../../config/env.js";
import { hasErrnoCode, messageOf } from "../../errors.js";
import { writeFileAtomic } from "../../files/atomic-write.js";
import { readTextFile } from "../../infra/fs/read-text-file.js";
import { tmuxHeldIfInstalled } from "../../infra/process/tmux.js";
import { trackPersistQueue } from "../reaping/persist-drain.js";
import { closedSessionsHydrated, isSessionClosed } from "../closed-sessions.js";
import { ptys } from "../registry.js";
import { createAskedQuestions } from "./asked-questions.js";
import type { AskedQuestionsFile } from "./asked-store.js";
import { createQuestionForgetter } from "./forget-question.js";

function textOf(file: string): string | null {
  try {
    return readTextFile(file);
  } catch (err) {
    if (hasErrnoCode(err) && err.code === "ENOENT") return null;
    throw err;
  }
}

/** The questions in `file`. One that is no JSON is set aside rather than written over. */
export const askedQuestionsFile = (file: string): AskedQuestionsFile => ({
  async read() {
    const text = textOf(file);
    if (text === null) return null;
    try {
      const saved: unknown = JSON.parse(text);
      return saved;
    } catch (err) {
      const aside = `${file}.unreadable-${Date.now()}`;
      await rename(file, aside);
      console.error(`[asked] the saved questions are no JSON and were moved to ${aside}: ${messageOf(err)}`);
      return null;
    }
  },
  write: (questions) => writeFileAtomic(file, JSON.stringify(questions, null, 2)),
});

const DEFAULT_BIND_HOST = "127.0.0.1";

// By address: servers can share a home, and each rewrites the whole of its file. Two cannot listen on one address.
export function askedQuestionsFileName(host: string, port: string | number): string {
  const suffix = host === DEFAULT_BIND_HOST ? "" : `-${host.replace(/[^\w.-]/g, "_")}`;
  return `asked-questions-${port}${suffix}.json`;
}

/** This server's questions to the user (#4229). */
export const askedQuestions = createAskedQuestions(askedQuestionsFile(path.join(MULMOTERMINAL_HOME, askedQuestionsFileName(BIND_HOST, PORT))));

const forgetter = createQuestionForgetter({
  forget: askedQuestions.forget,
  heldSessionIds: tmuxHeldIfInstalled,
  isAttached: (session) => ptys.has(session),
});
export const forgetQuestionOf = forgetter.forget;

const conversationChanges = new Map<string, number>();
/** How often the agent there has gone to another conversation, as far as it says so. */
export const conversationChangesOf = (session: string): number => conversationChanges.get(session) ?? 0;

/** The agent has gone to another conversation (`/clear`, `/resume`), which never asked and would get the answer. An
 *  answer on its way finds the count changed. */
export function dropQuestionOfLeftConversation(session: string): void {
  conversationChanges.set(session, conversationChangesOf(session) + 1);
  askedQuestions.forget(session).catch((err: unknown) => console.warn(`[asked] could not drop the question of a conversation left: ${messageOf(err)}`));
}

/** Once at the start, for the closes that could not be confirmed, or were cut short, before this server stopped. */
export const forgetQuestionsOfClosed = (): Promise<void> => closedSessionsHydrated.then(() => forgetter.forgetClosed(askedQuestions.all, isSessionClosed));

trackPersistQueue(() => forgetter.idle().then(askedQuestions.idle));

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
import { clearedAtOf } from "../transcript/cleared-transcripts.js";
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

/** Which conversation the agent there is in: when it was begun by a `/clear` or a `/resume`, or undefined for the one the
 *  session began with. A fork or a restart goes on with the same one. Claude Code only; no other agent says in time. */
export const conversationOf = clearedAtOf;

/** This server's questions to the user (#4229). */
export const askedQuestions = createAskedQuestions(askedQuestionsFile(path.join(MULMOTERMINAL_HOME, askedQuestionsFileName(BIND_HOST, PORT))), conversationOf);

const forgetter = createQuestionForgetter({
  forget: askedQuestions.forget,
  heldSessionIds: tmuxHeldIfInstalled,
  isAttached: (session) => ptys.has(session),
});
export const forgetQuestionOf = forgetter.forget;

/** Once at the start, for the closes that could not be confirmed, or were cut short, before this server stopped. */
export const forgetQuestionsOfClosed = (): Promise<void> => closedSessionsHydrated.then(() => forgetter.forgetClosed(askedQuestions.sessions, isSessionClosed));

trackPersistQueue(() => forgetter.idle().then(askedQuestions.idle));

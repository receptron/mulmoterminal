import path from "node:path";
import { rename } from "node:fs/promises";
import { MULMOTERMINAL_HOME, PORT } from "../../config/env.js";
import { hasErrnoCode, messageOf } from "../../errors.js";
import { writeFileAtomic } from "../../files/atomic-write.js";
import { readTextFile } from "../../infra/fs/read-text-file.js";
import { tmuxAvailable, tmuxHeldSessionIdsAsync } from "../../infra/process/tmux.js";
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

// By port: servers can share a home, and each rewrites the whole of its file. Two cannot share a port, and an agent asks
// the server it was started by.
export const ASKED_QUESTIONS_FILE = path.join(MULMOTERMINAL_HOME, `asked-questions-${PORT}.json`);
const onDisk = askedQuestionsFile(ASKED_QUESTIONS_FILE);

/** This server's questions to the user (#4229). */
export const askedQuestions = createAskedQuestions({ ...onDisk, read: () => closedSessionsHydrated.then(onDisk.read) }, isSessionClosed);

const forgetter = createQuestionForgetter({
  forget: askedQuestions.forget,
  // Without tmux a session is its terminal here.
  heldSessionIds: async () => (tmuxAvailable() ? tmuxHeldSessionIdsAsync() : []),
  isAttached: (session) => ptys.has(session),
});
export const forgetQuestionOf = forgetter.forget;

trackPersistQueue(() => forgetter.idle().then(askedQuestions.idle));

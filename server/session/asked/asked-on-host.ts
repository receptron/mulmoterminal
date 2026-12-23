import path from "node:path";
import { existsSync } from "node:fs";
import { MULMOTERMINAL_HOME } from "../../config/env.js";
import { writeFileAtomic } from "../../files/atomic-write.js";
import { readJsonFile } from "../../infra/fs/read-text-file.js";
import { closedSessionsHydrated, isSessionClosed } from "../closed-sessions.js";
import { createAskedQuestions } from "./asked-questions.js";

const ASKED_QUESTIONS_FILE = path.join(MULMOTERMINAL_HOME, "asked-questions.json");

/** This server's questions to the user (#4229). */
export const askedQuestions = createAskedQuestions(
  {
    async read() {
      await closedSessionsHydrated;
      return existsSync(ASKED_QUESTIONS_FILE) ? readJsonFile(ASKED_QUESTIONS_FILE) : null;
    },
    write: (questions) => writeFileAtomic(ASKED_QUESTIONS_FILE, JSON.stringify(questions, null, 2)),
  },
  isSessionClosed,
);

/** Without those of a session that is closed for now: opened again, it is asked again. */
export const openAskedQuestions = async () => (await askedQuestions.all()).filter(({ session }) => !isSessionClosed(session));

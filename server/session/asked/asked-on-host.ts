import path from "node:path";
import { existsSync } from "node:fs";
import { rename } from "node:fs/promises";
import { MULMOTERMINAL_HOME } from "../../config/env.js";
import { messageOf } from "../../errors.js";
import { writeFileAtomic } from "../../files/atomic-write.js";
import { readTextFile } from "../../infra/fs/read-text-file.js";
import { closedSessionsHydrated, isSessionClosed, rememberSessionClosed } from "../closed-sessions.js";
import { createAskedQuestions } from "./asked-questions.js";
import type { AskedQuestionsFile } from "./asked-store.js";

/** The questions in `file`. One that is no JSON is set aside rather than written over. */
export const askedQuestionsFile = (file: string): AskedQuestionsFile => ({
  async read() {
    if (!existsSync(file)) return null;
    const text = readTextFile(file);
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

const onDisk = askedQuestionsFile(path.join(MULMOTERMINAL_HOME, "asked-questions.json"));

/** This server's questions to the user (#4229). */
export const askedQuestions = createAskedQuestions({ ...onDisk, read: () => closedSessionsHydrated.then(onDisk.read) }, isSessionClosed);

/** Remembers that the user closed the session, whose question goes with it. */
export function closeWithItsQuestion(session: string): void {
  rememberSessionClosed(session);
  askedQuestions.forget(session).catch((err: unknown) => console.warn(`[asked] could not drop the question of ${session}: ${messageOf(err)}`));
}

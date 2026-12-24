// The saved questions, and the one way to change them (#4229).
import { isAskedQuestion, type AskedQuestion } from "../../../common/askUser.js";
import { isUnknownArray } from "../../../common/isUnknownArray.js";
import { createSavedMap, type SavedFile, type SavedMap } from "../../infra/fs/saved-map.js";

export type AskedQuestionsFile = SavedFile<AskedQuestion>;

/** By session: each has at most one. */
export type Questions = Map<string, AskedQuestion>;

export type AskedStore = SavedMap<AskedQuestion>;

/** The saved questions as a new process finds them: a send that was under way ended unseen. */
export function restoredQuestions(saved: unknown): Questions {
  const questions = isUnknownArray(saved) ? saved.filter(isAskedQuestion) : [];
  return new Map(questions.map((question) => [question.session, question.status === "sending" ? { ...question, status: "unknown" as const } : question]));
}

export const createAskedStore = (file: AskedQuestionsFile): AskedStore =>
  createSavedMap({ file, restore: restoredQuestions, unsaved: "[asked] could not save what became of a question" });

// Which AskUserQuestion dialogs a session has open, by tool_use_id (#3848). The newest hook cannot
// say so on its own: a background agent's hooks keep arriving while the question waits for an
// answer, and the first of them moves the newest event off the dialog. A question is closed only by
// its own PostToolUse (answered, from either end, or cancelled), by the turn ending, or by a new
// conversation (`SessionStart`, which a `/clear` sends without a Stop). Pure.
import { ASK_QUESTION_TOOL } from "../../../common/askQuestion.js";

const ENDS_TURN = new Set(["Stop", "StopFailure", "UserPromptSubmit", "SessionStart"]);
const ENDS_TOOL = new Set(["PostToolUse", "PostToolUseFailure"]);
const NONE: ReadonlySet<string> = new Set();

export function nextOpenQuestions(open: ReadonlySet<string>, event: string, toolName: string | undefined, toolUseId: string | undefined): ReadonlySet<string> {
  if (ENDS_TURN.has(event)) return open.size === 0 ? open : NONE;
  if (!toolUseId) return open;
  if (event === "PreToolUse" && toolName === ASK_QUESTION_TOOL) return open.has(toolUseId) ? open : new Set([...open, toolUseId]);
  if (ENDS_TOOL.has(event) && open.has(toolUseId)) return new Set([...open].filter((id) => id !== toolUseId));
  return open;
}

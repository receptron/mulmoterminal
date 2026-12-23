// Promoting the conversation being read (#3334): ask the server for a Claude session in its directory
// with the bundled skill asked to do it, then show that session as a grid cell.
import type { LibraryConversation } from "../../../common/library";
import type { PromoteTarget } from "../../../common/libraryPromote";
import type { RepeatTarget } from "../../../common/libraryRepeats";
import { askLibraryMemoryTidy, promoteLibraryConversation, promoteLibraryRepeat, type LibraryPromoteResult } from "../../composables/libraryApi";
import { placeStartedChat } from "../../composables/placeStartedChat";
import { onScreenNow } from "../../composables/onScreen";

type Refusals = Record<Exclude<LibraryPromoteResult["kind"], "started">, string>;

/** The sentence for each way a promote was refused. */
export const PROMOTE_REFUSALS: Refusals = {
  gone: "libraryView.promote.gone",
  "no-dir": "libraryView.promote.noDir",
  failed: "libraryView.promote.failed",
};

/** The same for tidying a project's memory. */
export const TIDY_REFUSALS: Refusals = {
  gone: "libraryView.memory.tidyAsk.gone",
  "no-dir": "libraryView.memory.tidyAsk.noDir",
  failed: "libraryView.promote.failed",
};

/** The same for a repeated instruction, which names no conversation. */
export const REPEAT_REFUSALS: Refusals = {
  gone: "libraryView.repeats.gone",
  "no-dir": "libraryView.repeats.noDir",
  failed: "libraryView.promote.failed",
};

/** Started, but the grid is full. */
const NO_CELL = "libraryView.promote.noCell";

/** Null when the session was started and has its cell, else the key of the sentence saying why not. */
export async function startPromote(conversation: LibraryConversation, target: PromoteTarget): Promise<string | null> {
  return placed(promoteLibraryConversation(conversation.id, conversation.cwd, target), PROMOTE_REFUSALS);
}

/** The same for a proposal to tidy one project's memory (#3334). */
export async function startMemoryTidy(slug: string): Promise<string | null> {
  return placed(askLibraryMemoryTidy(slug), TIDY_REFUSALS);
}

/** The same for an instruction typed again and again (#3334). */
export async function startRepeatPromote(id: string, target: RepeatTarget): Promise<string | null> {
  return placed(promoteLibraryRepeat(id, target), REPEAT_REFUSALS);
}

async function placed(starting: Promise<LibraryPromoteResult>, refusals: Refusals): Promise<string | null> {
  const asked = onScreenNow();
  const result = await starting;
  if (result.kind !== "started") return refusals[result.kind];
  // The seed runs at once (the skill asks before it writes anything), so the cell is no draft.
  return placeStartedChat({ id: result.chatId, agent: "claude", draft: false }, asked) ? null : NO_CELL;
}

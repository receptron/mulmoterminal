// Promoting the conversation being read (#3334): ask the server for a Claude session in its directory
// with the bundled skill asked to do it, then show that session as a grid cell.
import type { LibraryConversation } from "../../../common/library";
import type { PromoteTarget } from "../../../common/libraryPromote";
import type { RepeatTarget } from "../../../common/libraryRepeats";
import { askLibraryMemoryTidy, promoteLibraryConversation, promoteLibraryRepeat, type LibraryPromoteResult } from "../../composables/libraryApi";
import { placeSpawnedChat } from "../../composables/useSpawnedChat";
import { closeSeqNow } from "../../composables/useCellCloseNotice";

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

/** Null when the session was started and handed to the grid, else the refusal's sentence key. */
export async function startPromote(conversation: LibraryConversation, target: PromoteTarget): Promise<string | null> {
  const since = closeSeqNow();
  return placed(await promoteLibraryConversation(conversation.id, conversation.cwd, target), PROMOTE_REFUSALS, since);
}

/** The same for a proposal to tidy one project's memory (#3334). */
export async function startMemoryTidy(slug: string): Promise<string | null> {
  const since = closeSeqNow();
  return placed(await askLibraryMemoryTidy(slug), TIDY_REFUSALS, since);
}

/** The same for an instruction typed again and again (#3334). */
export async function startRepeatPromote(id: string, target: RepeatTarget): Promise<string | null> {
  const since = closeSeqNow();
  return placed(await promoteLibraryRepeat(id, target), REPEAT_REFUSALS, since);
}

function placed(result: LibraryPromoteResult, refusals: Refusals, since: number): string | null {
  if (result.kind !== "started") return refusals[result.kind];
  // The seed runs at once (the skill asks before it writes anything), so the cell is no draft.
  placeSpawnedChat({ id: result.chatId, agent: "claude", draft: false }, { since });
  return null;
}

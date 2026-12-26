// Tells the open cells when codex's name for a running session changes (#4367).
//
// Polling, not fs.watch, for codex-activity-watch.ts's reason. An unchanged index costs a stat per session.
import type { SessionNameEvent } from "../../../common/sessionNameChannel.js";
import { codexSessionName } from "../../agents/codex/codex-session-name.js";
import { messageOf } from "../../errors.js";
import { ptys } from "../registry.js";

export const CODEX_NAME_POLL_MS = 3000;
export const CODEX_NAME_REPEAT_PASSES = 10;

export interface CodexNameWatchDeps {
  runningIds: () => string[];
  /** undefined when it could not be read, which is not news. */
  nameOf: (sessionId: string) => Promise<string | null | undefined>;
  publish: (event: SessionNameEvent) => void;
}

/** One pass over the running sessions, telling what differs from the last told. Everything is told
 *  again at intervals: a cell also takes names from its own reads, and can miss a message, so what
 *  was told is not what every cell shows. */
export function createCodexNameCheck(deps: CodexNameWatchDeps): () => Promise<void> {
  const told = new Map<string, string | null>();
  let passes = 0;

  async function checkOne(sessionId: string): Promise<void> {
    const name = await deps.nameOf(sessionId);
    if (name === undefined || told.get(sessionId) === name) return;
    told.set(sessionId, name);
    deps.publish({ sessionId, name });
  }

  return async () => {
    if (passes % CODEX_NAME_REPEAT_PASSES === 0) told.clear();
    passes += 1;
    await Promise.all(deps.runningIds().map(checkOne));
  };
}

const runningCodexIds = (): string[] => [...ptys].filter(([, entry]) => entry.agent === "codex").map(([id]) => id);

export function startCodexNameWatch(publish: CodexNameWatchDeps["publish"]): void {
  const check = createCodexNameCheck({ runningIds: runningCodexIds, nameOf: codexSessionName, publish });
  const scheduleNext = (): void => {
    setTimeout(() => {
      check()
        .catch((err) => console.warn(`[codex-name] the names could not be checked: ${messageOf(err)}`))
        .finally(scheduleNext);
    }, CODEX_NAME_POLL_MS).unref();
  };
  scheduleNext();
}

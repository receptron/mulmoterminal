// Tells the open cells when codex's name for a running session changes (#4367).
//
// Polling, not fs.watch, for codex-activity-watch.ts's reason. An unchanged index costs a stat per session.
import type { SessionNameEvent } from "../../../common/sessionNameChannel.js";
import { codexSessionName } from "../../agents/codex/codex-session-name.js";
import { messageOf } from "../../errors.js";
import { ptys } from "../registry.js";

export const CODEX_NAME_POLL_MS = 3000;

export interface CodexNameWatchDeps {
  runningIds: () => string[];
  /** undefined when it could not be read, which is not news. */
  nameOf: (sessionId: string) => Promise<string | null | undefined>;
  publish: (event: SessionNameEvent) => void;
}

/** One pass over the running sessions, telling only what differs from the pass before. A session's
 *  first is told even without a name: a cell may have read one that is gone since. */
export function createCodexNameCheck(deps: CodexNameWatchDeps): () => Promise<void> {
  const told = new Map<string, string | null>();

  async function checkOne(sessionId: string): Promise<void> {
    const name = await deps.nameOf(sessionId);
    if (name === undefined || told.get(sessionId) === name) return;
    told.set(sessionId, name);
    deps.publish({ sessionId, name });
  }

  return async () => {
    const running = new Set(deps.runningIds());
    [...told.keys()].filter((id) => !running.has(id)).forEach((id) => told.delete(id));
    await Promise.all([...running].map(checkOne));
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

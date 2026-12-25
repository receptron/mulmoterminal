import { onScopeDispose, readonly, ref, shallowRef, watch } from "vue";
import { CREATE_DIR_ROUTE, isCreateDirRefusal, type CreateDirFailure, type CreateDirRequest, type MissingDirChoice } from "../../common/missingDir";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";
import { missingDirMode, saveMissingDirMode } from "./missingDirMode";
import { onScreenNow, type OnScreen } from "./onScreen";

/** What to start once the folder is there, told the screen it was asked for on. */
export type StartInDir = (asked: OnScreen) => void;

export interface MissingDirProblem {
  reason: CreateDirFailure | "request";
  detail: string;
}

async function requestDir(request: CreateDirRequest): Promise<MissingDirProblem | null> {
  try {
    const response = await fetchWithTimeout(
      CREATE_DIR_ROUTE,
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request) },
      SLOW_COMMAND_TIMEOUT_MS,
    );
    if (response.ok) return null;
    const body: unknown = await response.json().catch(() => null);
    return isCreateDirRefusal(body) ? body : { reason: "request", detail: `HTTP ${response.status}` };
  } catch (err) {
    return { reason: "request", detail: err instanceof Error ? err.message : String(err) };
  }
}

// A start in a folder that does not exist: asks what to do, or does what the setting says. Everything
// here is about the text the field held, so it goes the moment the text changes.
export function useMissingDir(typed: () => string, recheck: (path: string) => Promise<unknown>) {
  const waiting = shallowRef<{ path: string; start: StartInDir } | null>(null);
  const creating = ref(false);
  const problem = shallowRef<MissingDirProblem | null>(null);
  let disposed = false;
  onScopeDispose(() => (disposed = true));

  watch(typed, () => {
    waiting.value = null;
    problem.value = null;
  });

  const stillWanted = (path: string): boolean => !disposed && typed() === path;

  async function create(path: string, choice: MissingDirChoice, start: StartInDir): Promise<boolean> {
    const asked = onScreenNow();
    problem.value = null;
    creating.value = true;
    const failed = await requestDir({ path, gitInit: choice === "create-git" });
    creating.value = false;
    if (!stillWanted(path)) return failed === null;
    waiting.value = null;
    problem.value = failed;
    // A failure can leave the folder made, and the form must not go on calling it missing.
    if (failed) await recheck(path);
    else start(asked);
    return failed === null;
  }

  async function open(path: string, start: StartInDir): Promise<void> {
    const mode = missingDirMode.value;
    if (creating.value || mode === "refuse") return;
    if (mode === "ask") {
      problem.value = null;
      waiting.value = { path, start };
    } else await create(path, mode, start);
  }

  async function choose(choice: MissingDirChoice, remember: boolean): Promise<void> {
    const asked = waiting.value;
    if (!asked || creating.value) return;
    if (choice === "refuse") waiting.value = null;
    else if (!(await create(asked.path, choice, asked.start))) return;
    if (remember) await saveMissingDirMode(choice, { explain: false });
  }

  return { waiting: readonly(waiting), creating: readonly(creating), problem: readonly(problem), open, choose };
}

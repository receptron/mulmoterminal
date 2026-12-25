import { onScopeDispose, readonly, ref, shallowRef, watch } from "vue";
import { CREATE_DIR_ROUTE, isCreateDirRefusal, type CreateDirFailure, type CreateDirRequest, type MissingDirChoice } from "../../common/missingDir";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";
import { missingDirMode, saveMissingDirMode, sinceThisPick } from "./missingDirMode";
import { onScreenNow, type OnScreen } from "./onScreen";

/** What to start once the folder is there, told the screen it was asked for on. */
export type StartInDir = (asked: OnScreen) => void;

/** A start that found its folder missing: the screen it was pressed on, and whether the keyboard is still where it was. */
export interface MissingStart {
  path: string;
  start: StartInDir;
  asked: OnScreen;
  keyboardStayed: boolean;
}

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
// here is about the text the field held, so it goes the moment the text changes, or the form.
export function useMissingDir(typed: () => string, recheck: (path: string) => Promise<unknown>) {
  const waiting = shallowRef<MissingStart | null>(null);
  const creating = ref(false);
  const problem = shallowRef<MissingDirProblem | null>(null);
  // Counted rather than compared: text changed and typed back is not the start that was pressed.
  let edits = 0;
  onScopeDispose(() => edits++);
  watch(
    typed,
    () => {
      edits++;
      waiting.value = null;
      problem.value = null;
    },
    { flush: "sync" },
  );
  // Settings answered it in the meantime.
  watch(missingDirMode, () => (waiting.value = null));

  /** Says, whenever asked later, whether the field and the form are still as they are now. */
  const sinceNow = (): (() => boolean) => {
    const before = edits;
    return () => edits === before;
  };

  async function create({ path, start, asked }: MissingStart, choice: MissingDirChoice): Promise<boolean> {
    const stillWanted = sinceNow();
    problem.value = null;
    creating.value = true;
    const failed = await requestDir({ path, gitInit: choice === "create-git" });
    creating.value = false;
    if (!stillWanted()) return failed === null;
    waiting.value = null;
    problem.value = failed;
    if (!failed) start(asked);
    // Whether it failed or not the folder can be there now, and the form must not go on calling it missing.
    await recheck(path);
    return failed === null;
  }

  async function open(missing: MissingStart): Promise<void> {
    const mode = missingDirMode.value;
    if (creating.value || mode === "refuse") return;
    if (mode === "ask") {
      problem.value = null;
      waiting.value = missing;
    } else await create(missing, mode);
  }

  async function choose(choice: MissingDirChoice, remember: boolean): Promise<void> {
    const missing = waiting.value;
    if (!missing || creating.value) return;
    const newestPick = sinceThisPick();
    if (choice === "refuse") waiting.value = null;
    else if (!(await create({ ...missing, asked: onScreenNow() }, choice))) return;
    // Another answer given in Settings while the folder was made is the newer one.
    if (remember && newestPick()) await saveMissingDirMode(choice, { explain: false });
  }

  return { waiting: readonly(waiting), creating: readonly(creating), problem: readonly(problem), open, choose, sinceNow };
}

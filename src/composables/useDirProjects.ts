import { reactive, watch } from "vue";
import { DIR_PROJECT_ROUTE, DIR_PROJECT_TTL_MS, isProjectRepo, type ProjectRepo } from "../../common/dirProject";
import { latestRequests, staleCacheKeys } from "../components/rosterCache";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";

/** Which project each directory belongs to, asked again only when the answer is old. */
export function useDirProjects(dirsInUse: () => ReadonlySet<string>) {
  const answered = reactive(new Map<string, { project: ProjectRepo; atMs: number }>());
  // Shown while the server cannot say, and asked again on the next refresh.
  const assumed = reactive(new Map<string, ProjectRepo>());
  const pending = new Set<string>();
  const requests = latestRequests();

  const ask = async (cwd: string): Promise<ProjectRepo | null> => {
    try {
      const res = await fetchWithTimeout(`${DIR_PROJECT_ROUTE}?cwd=${encodeURIComponent(cwd)}`);
      const body: unknown = res.ok ? await res.json() : null;
      return isProjectRepo(body) ? body : null;
    } catch {
      return null;
    }
  };

  const isFresh = (cwd: string): boolean => {
    const known = answered.get(cwd);
    return known !== undefined && performance.now() - known.atMs < DIR_PROJECT_TTL_MS;
  };

  const seed = async (cwd: string): Promise<void> => {
    if (isFresh(cwd) || pending.has(cwd)) return;
    const request = requests.begin(cwd);
    pending.add(cwd);
    const project = await ask(cwd);
    // First: one that left and came back is asked about again, and that request is the pending one.
    if (!requests.isLatest(cwd, request)) return;
    pending.delete(cwd);
    if (project) answered.set(cwd, { project, atMs: performance.now() });
    else assumed.set(cwd, { key: cwd, name: cwd });
  };

  // One that comes back may hold another checkout by then.
  const forgetOthers = (cwds: ReadonlySet<string>): void => {
    [answered, assumed, pending].forEach((known) => staleCacheKeys(known.keys(), cwds).forEach((cwd) => known.delete(cwd)));
    requests.retain(cwds);
  };

  // Whether or not anyone refreshes: the roster can be off screen while a directory leaves and comes back.
  watch(dirsInUse, forgetOthers);

  const refresh = (): void => dirsInUse().forEach((cwd) => void seed(cwd));

  return { of: (cwd: string): ProjectRepo | undefined => answered.get(cwd)?.project ?? assumed.get(cwd), refresh };
}

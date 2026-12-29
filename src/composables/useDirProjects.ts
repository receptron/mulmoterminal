import { reactive } from "vue";
import { DIR_PROJECT_ROUTE, isProjectRepo, type ProjectRepo } from "../../common/dirProject";
import { latestRequests, staleCacheKeys } from "../components/rosterCache";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";

/** Which project each directory belongs to, asked once per directory: a repository's remote almost never changes. */
export function useDirProjects() {
  const answered = reactive(new Map<string, ProjectRepo>());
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

  const seed = async (cwd: string): Promise<void> => {
    if (answered.has(cwd) || pending.has(cwd)) return;
    pending.add(cwd);
    const request = requests.begin(cwd);
    const project = await ask(cwd);
    pending.delete(cwd);
    if (!requests.isLatest(cwd, request)) return;
    if (project) answered.set(cwd, project);
    else assumed.set(cwd, { key: cwd, name: cwd });
  };

  const refresh = (cwds: ReadonlySet<string>): void => {
    [answered, assumed].forEach((known) => staleCacheKeys(known.keys(), cwds).forEach((cwd) => known.delete(cwd)));
    requests.retain(cwds);
    cwds.forEach((cwd) => void seed(cwd));
  };

  return { of: (cwd: string): ProjectRepo | undefined => answered.get(cwd) ?? assumed.get(cwd), refresh };
}

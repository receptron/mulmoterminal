// The published npm package a cell's directory belongs to, asked once per directory: publication
// does not change often enough to poll for, and the server caches the registry's answer.
import { ref, watch, type Ref } from "vue";
import { isRecord } from "../../common/isRecord";
import { isNpmPackage, type NpmPackage } from "../../common/npmPackage";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";
import { createLastKnown } from "./lastKnown";

// Per directory, so a cell switching back shows the link at once; it is still asked again each time.
const lastPackage = createLastKnown<NpmPackage | null>();

const npmPackageOf = (body: unknown): NpmPackage | null => (isRecord(body) && isNpmPackage(body.npm) ? body.npm : null);

async function fetchNpmPackage(dir: string): Promise<NpmPackage | null> {
  const res = await fetchWithTimeout(
    "/api/npm-package",
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: dir }) },
    SLOW_COMMAND_TIMEOUT_MS,
  );
  const body: unknown = res.ok ? await res.json() : null;
  // A failed or unreadable answer throws, so only a real one (a package, or none) is remembered.
  if (!isRecord(body) || !("npm" in body)) throw new Error(`/api/npm-package gave no answer for ${dir} (HTTP ${res.status})`);
  return npmPackageOf(body);
}

export function useNpmPackage(cwd: Readonly<Ref<string | null>>) {
  const npmPackage = ref<NpmPackage | null>(null);
  let request = 0; // drops an answer for a directory the cell has already left

  async function lookUp(dir: string, id: number): Promise<void> {
    const remember = lastPackage.setterFor(dir);
    try {
      const found = await fetchNpmPackage(dir);
      if (id !== request) return;
      npmPackage.value = found;
      remember(found);
    } catch {
      if (id === request) npmPackage.value = null; // best-effort — the link just won't appear
    }
  }

  function refresh(dir: string | null): void {
    const id = ++request;
    npmPackage.value = dir ? (lastPackage.get(dir) ?? null) : null;
    if (dir) void lookUp(dir, id);
  }

  watch(cwd, refresh, { immediate: true });
  return { npmPackage };
}

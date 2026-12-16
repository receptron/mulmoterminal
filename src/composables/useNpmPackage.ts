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
  return res.ok ? npmPackageOf(await res.json()) : null;
}

export function useNpmPackage(cwd: Readonly<Ref<string | null>>) {
  const npmPackage = ref<NpmPackage | null>(null);
  let request = 0; // drops an answer for a directory the cell has already left

  async function refresh(dir: string | null): Promise<void> {
    const id = ++request;
    npmPackage.value = dir ? (lastPackage.get(dir) ?? null) : null;
    if (!dir) return;
    try {
      const found = await fetchNpmPackage(dir);
      lastPackage.set(dir, found);
      if (id === request) npmPackage.value = found;
    } catch {
      // best-effort — the link just won't appear
    }
  }

  watch(cwd, (dir) => void refresh(dir), { immediate: true });
  return { npmPackage };
}

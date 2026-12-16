// Which forge a cell's directory's remote is on, and that forge's pages (forgeLinks.ts), read from
// POST /api/git-remote whenever the directory changes (launch, server-confirmed cwd, restore).
import { ref, watch, type Ref } from "vue";
import { forgeSectionOf, type ForgeSection } from "../components/forgeLinks";
import { jsonBody } from "../jsonBody";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";
import { createLastKnown } from "./lastKnown";

// Per directory, so a cell switching back shows the section, and so the counts, before the lookup answers.
const lastSection = createLastKnown<ForgeSection | null>();

async function fetchForgeSection(dir: string): Promise<ForgeSection | null> {
  const res = await fetchWithTimeout(
    "/api/git-remote",
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: dir }) },
    SLOW_COMMAND_TIMEOUT_MS,
  );
  return forgeSectionOf((res.ok ? await jsonBody(res) : {}).forge);
}

export function useForgeSection(cwd: Readonly<Ref<string | null>>) {
  const forgeSection = ref<ForgeSection | null>(null);
  let request = 0; // drops an answer for a directory the cell has already left (cwd can change fast)

  async function refresh(dir: string | null): Promise<void> {
    const id = ++request;
    // Set before the lookup, not after: the counts beside the path are asked for as soon as this is
    // non-null, and the previous directory's links must not be paired with the next one's numbers.
    forgeSection.value = dir ? (lastSection.get(dir) ?? null) : null;
    if (!dir) return;
    try {
      const found = await fetchForgeSection(dir);
      lastSection.set(dir, found);
      if (id === request) forgeSection.value = found;
    } catch {
      if (id === request) forgeSection.value = null; // best-effort — the links just won't appear
    }
  }

  watch(cwd, (dir) => void refresh(dir), { immediate: true });
  return { forgeSection };
}

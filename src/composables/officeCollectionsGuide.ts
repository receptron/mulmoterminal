// The examples over the office's list of collections (OfficeGuide.vue): whether they are shown,
// whether the workspace has no collection yet, and starting on the one chosen.
import { computed, ref, watch } from "vue";
import { router } from "../router";
import { OFFICE_ROUTE, officeMode } from "./officeMode";
import { readOfficeCollections } from "./officeCollections";
import { startOfficeRequest } from "./officeDocuments";

export function useOfficeCollectionsGuide(onList: () => boolean) {
  const shown = computed(() => officeMode.value && onList());
  // Null until read. A list that could not be read is not an empty one: the row, not the cards.
  const count = ref<number | null>(null);
  const busy = ref(false);
  const full = ref(false);

  // Counted up each time the list comes on screen or leaves it. What was asked for on an earlier visit, a read or a
  // start, is dropped: the list being on screen again does not mean the user still wants it.
  let visit = 0;
  watch(
    shown,
    async (on) => {
      full.value = false;
      busy.value = false;
      const mine = ++visit;
      count.value = null;
      if (!on) return;
      const rows = await readOfficeCollections();
      if (mine === visit) count.value = rows ? rows.length : null;
    },
    { immediate: true },
  );

  /** The request waits in the message box of an office conversation, which is gone to. */
  async function start(request: string): Promise<void> {
    if (busy.value) return;
    busy.value = true;
    full.value = false;
    const mine = visit;
    const outcome = await startOfficeRequest(request, () => shown.value && mine === visit);
    if (mine !== visit) return;
    busy.value = false;
    if (outcome === "full") full.value = true;
    else if (outcome === "ready") void router.push({ name: OFFICE_ROUTE });
  }

  return { shown, empty: computed(() => count.value === 0), busy, full, start };
}

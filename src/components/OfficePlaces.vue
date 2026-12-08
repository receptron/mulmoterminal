<script setup lang="ts">
// The office's places, first on the toolbar while the app is in office mode: the documents and the
// collections, as peers (plans/feat-office-toolbar-switch.md). The conversations follow them as a
// menu (OfficeBar.vue): a chat is something started or gone back to, not a place to stand in.
// Named in words: someone coming from an office suite reads a label before an icon.
import { computed } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import { router } from "../router";
import { OFFICE_DOCUMENTS_PLACE } from "../composables/officeMode";
import { browseGotoIndex } from "../composables/useCollectionBrowse";

const props = defineProps<{ collectionsActive: boolean }>();
const { t } = useI18n();
const route = useRoute();

const PLACE = "flex cursor-pointer items-center gap-1.5 rounded-md border-0 px-2.5 py-1 text-[13px] leading-none";
const stateClass = (active: boolean): string => (active ? "bg-accent-bg text-on-accent" : "bg-transparent text-muted hover:bg-hover hover:text-fg");

const places = computed(() => [
  { id: "documents", icon: "description", label: t("office.documents"), tip: t("office.documentsTip"), active: route.name === OFFICE_DOCUMENTS_PLACE },
  { id: "collections", icon: "database", label: t("office.collections"), tip: t("office.collectionsTip"), active: props.collectionsActive },
]);

const GO: Record<string, () => void> = {
  documents: () => void router.push({ name: OFFICE_DOCUMENTS_PLACE }),
  // The workspace's, named as null: the office is always in the workspace.
  collections: () => browseGotoIndex("collection", null),
};
</script>

<template>
  <span data-testid="office-places" class="inline-flex flex-none items-center gap-[3px] font-sans" role="group" :aria-label="t('office.places')">
    <button
      v-for="place in places"
      :key="place.id"
      type="button"
      :data-testid="`office-place-${place.id}`"
      :class="[PLACE, stateClass(place.active)]"
      :data-tip="place.tip"
      :aria-current="place.active ? 'page' : undefined"
      @click="GO[place.id]?.()"
    >
      <span class="material-symbols-outlined text-[17px] leading-none" aria-hidden="true">{{ place.icon }}</span>
      <span>{{ place.label }}</span>
    </button>
  </span>
</template>

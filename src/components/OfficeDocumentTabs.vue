<script setup lang="ts">
// The office's document tabs, above its chat (plans/feat-office-document-tabs.md): one per
// conversation on the grid that is about a document. Choosing one shows that conversation, whose
// pane still holds its document; closing one closes the conversation and shows the next tab, or
// the documents list when no office conversation is left.
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { OfficeDocumentKind } from "../../common/officeDocuments";
import type { AttentionStatus } from "./attentionStatus";
import { OFFICE_DOCUMENTS_PLACE, OFFICE_ROUTE } from "../composables/officeMode";
import { replyStatus } from "../composables/replyFilesRefresh";
import { router } from "../router/index";
import { useOfficeDocumentTabs } from "../composables/useOfficeDocumentTabs";

const props = defineProps<{ statuses: Readonly<Record<number, AttentionStatus>>; inBackground: Readonly<Record<number, boolean>> }>();
const { t } = useI18n();
// The router singleton rather than useRoute(): GridView is mounted without the plugin in its specs.
const inOffice = computed(() => router.currentRoute.value.name === OFFICE_ROUTE);
// Background work counted as not working, as the reply strip does: a turn that left a task running has ended.
const statuses = (): Record<number, AttentionStatus | null> =>
  Object.fromEntries(
    Object.entries(props.statuses).map(([uid, status]) => [uid, replyStatus({ status, inBackground: props.inBackground[Number(uid)] === true })]),
  );
const { tabs, shownUid, select, close } = useOfficeDocumentTabs({
  statuses,
  active: () => inOffice.value,
  leaveForList: () => void router.push({ name: OFFICE_DOCUMENTS_PLACE }),
});
const shown = computed(() => inOffice.value && tabs.value.length > 0);

const ICON: Record<OfficeDocumentKind, string> = { document: "description", spreadsheet: "table_chart", slides: "slideshow" };
const TAB = "flex h-full min-w-0 max-w-[240px] cursor-pointer items-center gap-1.5 border-0 bg-transparent px-2.5 text-[12px] text-inherit";
</script>

<template>
  <nav
    v-if="shown"
    data-testid="office-document-tabs"
    class="flex h-8 flex-none items-stretch overflow-x-auto border-b border-border bg-panel"
    :aria-label="t('office.documentTabs')"
  >
    <div
      v-for="tab in tabs"
      :key="tab.uid"
      class="group flex shrink-0 items-stretch border-r border-border"
      :class="tab.uid === shownUid ? 'bg-deep text-fg' : 'text-secondary hover:bg-hover hover:text-fg'"
    >
      <button type="button" :class="TAB" :aria-current="tab.uid === shownUid ? 'page' : undefined" data-testid="office-document-tab" @click="select(tab.uid)">
        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">{{ ICON[tab.kind] }}</span>
        <span class="truncate" data-testid="office-document-tab-title">{{ tab.title }}</span>
      </button>
      <button
        type="button"
        class="mr-1 flex w-5 cursor-pointer items-center justify-center self-center rounded border-0 bg-transparent text-[14px] text-secondary hover:bg-hover hover:text-fg"
        :aria-label="t('office.documentTabClose', { title: tab.title })"
        :data-tip="t('office.documentTabClose', { title: tab.title })"
        data-testid="office-document-tab-close"
        @click="close(tab.uid)"
      >
        <span class="material-symbols-outlined" aria-hidden="true">close</span>
      </button>
    </div>
  </nav>
</template>

<script setup lang="ts">
// What the toolbar offers while the office is on screen: a new conversation, the documents, and
// the earlier conversations (plans/feat-office-toolbar-switch.md). Kept to these: the office shows
// one conversation at a time, and what supervises many sessions belongs to the grid.
import { onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useOfficeChats } from "../composables/officeChats";
import { agoIn, type OfficeChat } from "./officeCell";
import OfficeDocuments from "./OfficeDocuments.vue";
import { OFFICE_DOCUMENTS_ROUTE, officeDocumentRows } from "../../common/officeDocuments";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { officeDocumentsOpen, officeStartDecided } from "../composables/officeBarState";

const { t, locale } = useI18n();
const BTN =
  "flex cursor-pointer items-center gap-1 rounded border border-border bg-transparent px-2 py-0.5 text-[12px] text-dim hover:text-fg disabled:cursor-default disabled:opacity-50 disabled:hover:text-dim";

const { chats, status, hasRoom, load, startNew, open } = useOfficeChats();
const listOpen = ref(false);
const documentsOpen = officeDocumentsOpen;

// Someone with documents starts from them; someone with none starts in the chat. Once per page:
// coming back to the office from the grid finds it as it was left.
let asking = false;
onMounted(async () => {
  if (officeStartDecided()) return;
  asking = true;
  try {
    const res = await fetchWithTimeout(OFFICE_DOCUMENTS_ROUTE);
    const any = res.ok && officeDocumentRows(await res.json()).length > 0;
    if (any && asking) documentsOpen.value = true;
  } catch {
    // The list could not be read: the chat is there either way.
  }
});
// Left for the grid before the answer came: it must not open the list over an office found closed.
onUnmounted(() => {
  asking = false;
});
const now = ref(Date.now());

function toggleDocuments(): void {
  asking = false;
  documentsOpen.value = !documentsOpen.value;
}

function toggleList(): void {
  asking = false;
  listOpen.value = !listOpen.value;
  if (!listOpen.value) return;
  now.value = Date.now();
  void load();
}

const STATE_KEY: Partial<Record<OfficeChat["state"], string>> = { current: "office.current", open: "office.open", busy: "office.busy" };
/** The mark beside a conversation that is not simply there to be resumed, or null. */
function stateLabel(chat: OfficeChat): string | null {
  const key = STATE_KEY[chat.state];
  return key ? t(key) : null;
}
/** A free conversation needs a cell of its own; one already in a cell only needs showing. */
const canOpen = (chat: OfficeChat): boolean => chat.uid !== null || (chat.state === "free" && hasRoom.value);

function choose(chat: OfficeChat): void {
  if (!canOpen(chat)) return;
  open(chat);
  listOpen.value = false;
  documentsOpen.value = false;
}

function startNewChat(): void {
  asking = false;
  startNew();
  documentsOpen.value = false;
}
</script>

<template>
  <div data-testid="office-bar" class="flex flex-none items-center gap-2 font-sans">
    <button
      type="button"
      data-testid="office-new-chat-btn"
      :class="BTN"
      :disabled="!hasRoom"
      :data-tip="hasRoom ? t('office.newChatTip') : t('office.newChatFull')"
      @click="startNewChat"
    >
      <span class="material-symbols-outlined text-[16px]" aria-hidden="true">add_comment</span>
      <span>{{ t("office.newChat") }}</span>
    </button>
    <button
      type="button"
      data-testid="office-documents-btn"
      :class="BTN"
      :data-tip="t('office.documentsTip')"
      :aria-expanded="documentsOpen"
      @click="toggleDocuments"
    >
      <span class="material-symbols-outlined text-[16px]" aria-hidden="true">folder_open</span>
      <span>{{ t("office.documents") }}</span>
    </button>
    <OfficeDocuments v-if="documentsOpen" @close="documentsOpen = false" />
    <div class="relative" @keydown.esc="listOpen = false">
      <button type="button" data-testid="office-chats-btn" :class="BTN" :data-tip="t('office.chatsTip')" :aria-expanded="listOpen" @click="toggleList">
        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">forum</span>
        <span>{{ t("office.chats") }}</span>
        <span class="material-symbols-outlined text-[16px]" aria-hidden="true">{{ listOpen ? "expand_less" : "expand_more" }}</span>
      </button>
      <template v-if="listOpen">
        <div class="fixed inset-0 z-[60]" data-testid="office-chats-backdrop" @click="listOpen = false" />
        <div
          data-testid="office-chats-menu"
          role="menu"
          class="absolute left-0 top-full z-[61] mt-1 max-h-[60vh] w-[360px] overflow-y-auto rounded border border-border bg-panel py-1 text-[12px] shadow-lg"
        >
          <p v-if="status === 'loading' && chats.length === 0" class="m-0 px-3 py-2 text-dim">{{ t("office.loading") }}</p>
          <p v-else-if="status === 'failed'" data-testid="office-chats-failed" class="m-0 px-3 py-2 text-dim">{{ t("office.failed") }}</p>
          <p v-else-if="chats.length === 0" data-testid="office-chats-none" class="m-0 px-3 py-2 text-dim">{{ t("office.none") }}</p>
          <button
            v-for="chat in chats"
            :key="chat.uid ?? `${chat.account ?? ''}:${chat.id}`"
            type="button"
            role="menuitem"
            data-testid="office-chat-row"
            :data-state="chat.state"
            class="flex w-full cursor-pointer items-center gap-2 border-0 px-3 py-1.5 text-left text-fg disabled:cursor-default disabled:opacity-50"
            :class="chat.state === 'current' ? 'bg-hover' : 'bg-transparent hover:bg-hover disabled:hover:bg-transparent'"
            :disabled="!canOpen(chat)"
            @click="choose(chat)"
          >
            <span class="min-w-0 flex-1 truncate">{{ chat.title || t("office.newChat") }}</span>
            <span v-if="stateLabel(chat)" class="flex-none rounded-sm border border-border px-1 text-[10px] text-dim">{{ stateLabel(chat) }}</span>
            <span v-if="chat.mtime !== null" class="flex-none text-[11px] text-dim">{{ agoIn(locale, chat.mtime, now) }}</span>
          </button>
        </div>
      </template>
    </div>
  </div>
</template>

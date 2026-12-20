<script setup lang="ts">
// The office's conversations, beside its places on the toolbar: a menu that starts a new one or
// goes back to an earlier one (plans/feat-office-toolbar-switch.md). Lit while a conversation is
// what is on screen. The office shows one conversation at a time, and what supervises many
// sessions belongs to the grid.
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import { router } from "../router";
import { useOfficeChats } from "../composables/officeChats";
import { agoIn, type OfficeChat } from "./officeCell";
import { OFFICE_DOCUMENTS_ROUTE, listedDocumentRows } from "../../common/officeDocuments";
import { readOfficeCollections } from "../composables/officeCollections";
import { browseGotoIndex } from "../composables/useCollectionBrowse";
import { OFFICE_DOCUMENTS_PLACE, OFFICE_ROUTE } from "../composables/officeMode";
import { firstOfficePlace } from "./officeFirstLook";
import { watchUserInput } from "../composables/userInputSince";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { officeChoices, officeStartDecided } from "../composables/officeBarState";

const { t, locale } = useI18n();
// The same look as the places it follows (OfficePlaces.vue).
const PLACE = "flex cursor-pointer items-center gap-1.5 rounded-md border-0 px-2.5 py-1 text-[13px] leading-none";
const ROW = "flex w-full cursor-pointer items-center gap-2 border-0 px-3 py-1.5 text-left text-fg disabled:cursor-default disabled:opacity-50";
const route = useRoute();
const onChat = computed(() => route.name === OFFICE_ROUTE);
// A conversation is shown in the office's chat, wherever in the office it was asked for.
const showChat = (): void => {
  if (router.currentRoute.value.name !== OFFICE_ROUTE) void router.push({ name: OFFICE_ROUTE });
};

const { chats, status, hasRoom, load, startNew, open } = useOfficeChats();
const listOpen = ref(false);

// Where the office opens is by what the reader has (officeFirstLook.ts). Once per page: coming back
// to the chat finds it as it was left.
let asking = false;
async function countDocuments(): Promise<number | null> {
  try {
    const res = await fetchWithTimeout(OFFICE_DOCUMENTS_ROUTE);
    return res.ok ? (listedDocumentRows(await res.json())?.length ?? null) : null;
  } catch {
    return null;
  }
}
onMounted(async () => {
  // Only the conversation's own address is a start nobody chose: any other place was asked for.
  if (router.currentRoute.value.name !== OFFICE_ROUTE || officeStartDecided()) return;
  asking = true;
  const choicesBefore = officeChoices();
  // Not a list of the things that count as beginning here: anything the user does moves nothing.
  const input = watchUserInput();
  const [documents, collections] = await Promise.all([countDocuments(), readOfficeCollections()]);
  input.stop();
  // Asked from the chat, and answered for it: the user may have gone somewhere, or begun here.
  if (!asking || input.touched() || officeChoices() !== choicesBefore || router.currentRoute.value.name !== OFFICE_ROUTE) return;
  // In place of the chat's entry, which nobody chose: going back does not land on it.
  const place = firstOfficePlace(documents, collections === null ? null : collections.length);
  if (place === "documents") void router.replace({ name: OFFICE_DOCUMENTS_PLACE });
  else if (place === "collections") browseGotoIndex("collection", null);
});
// Left before the answer came: it must not move someone who is already elsewhere, nor someone who
// went elsewhere and came back to the conversation by their own choice.
onUnmounted(() => {
  asking = false;
});
watch(onChat, (on) => {
  if (!on) asking = false;
});
const now = ref(Date.now());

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
  asking = false;
  open(chat);
  listOpen.value = false;
  showChat();
}

function startNewChat(): void {
  if (!hasRoom.value) return;
  asking = false;
  startNew();
  listOpen.value = false;
  showChat();
}
</script>

<template>
  <div data-testid="office-bar" class="relative ml-[3px] flex flex-none items-center font-sans" @keydown.esc="listOpen = false">
    <button
      type="button"
      data-testid="office-chats-btn"
      :class="[PLACE, onChat ? 'bg-accent-bg text-on-accent' : 'bg-transparent text-muted hover:bg-hover hover:text-fg']"
      :data-tip="t('office.chatsTip')"
      :aria-expanded="listOpen"
      :aria-current="onChat ? 'page' : undefined"
      @click="toggleList"
    >
      <span class="material-symbols-outlined text-[17px] leading-none" aria-hidden="true">forum</span>
      <span>{{ t("office.chats") }}</span>
      <span class="material-symbols-outlined text-[16px] leading-none" aria-hidden="true">{{ listOpen ? "expand_less" : "expand_more" }}</span>
    </button>
    <template v-if="listOpen">
      <div class="fixed inset-0 z-[60]" data-testid="office-chats-backdrop" @click="listOpen = false" />
      <div
        data-testid="office-chats-menu"
        role="menu"
        class="absolute left-0 top-full z-[61] mt-1 max-h-[60vh] w-[360px] overflow-y-auto rounded border border-border bg-panel py-1 text-[12px] shadow-lg"
      >
        <button
          type="button"
          role="menuitem"
          data-testid="office-new-chat-btn"
          :class="[ROW, 'bg-transparent hover:bg-hover disabled:hover:bg-transparent']"
          :disabled="!hasRoom"
          :data-tip="hasRoom ? t('office.newChatTip') : t('office.newChatFull')"
          @click="startNewChat"
        >
          <span class="material-symbols-outlined text-[16px]" aria-hidden="true">add_comment</span>
          <span>{{ t("office.newChat") }}</span>
        </button>
        <div class="my-1 border-t border-border" role="separator" />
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
          :class="[ROW, chat.state === 'current' ? 'bg-hover' : 'bg-transparent hover:bg-hover disabled:hover:bg-transparent']"
          :disabled="!canOpen(chat)"
          @click="choose(chat)"
        >
          <span class="min-w-0 flex-1 truncate">{{ chat.title || t("office.untitledChat") }}</span>
          <span v-if="stateLabel(chat)" class="flex-none rounded-sm border border-border px-1 text-[10px] text-dim">{{ stateLabel(chat) }}</span>
          <span v-if="chat.mtime !== null" class="flex-none text-[11px] text-dim">{{ agoIn(locale, chat.mtime, now) }}</span>
        </button>
      </div>
    </template>
  </div>
</template>

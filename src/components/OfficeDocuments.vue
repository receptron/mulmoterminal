<script setup lang="ts">
// Office mode's documents, a place of the office beside its chat: what the user has made, newest
// first. Choosing one shows it beside a conversation that is told what it is about, in the chat;
// "make something new" goes to the chat too.
import { onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { OfficeDocumentKind, OfficeDocumentRow } from "../../common/officeDocuments";
import { useOfficeDocuments } from "../composables/officeDocuments";
import { agoIn } from "./officeCell";
import OfficeDocumentVersions from "./OfficeDocumentVersions.vue";
import { officeStartDecided } from "../composables/officeBarState";
import OfficeGuide from "./OfficeGuide.vue";

const { t, locale } = useI18n();
const emit = defineEmits<{ close: [] }>();
const { documents, status, load, open, remove, versions, restore, startNew, startRequest } = useOfficeDocuments();
/** The document whose versions are shown under its row, if any. */
const versionsOf = ref<string | null>(null);
const toggleVersions = (doc: OfficeDocumentRow): void => {
  versionsOf.value = versionsOf.value === doc.id ? null : doc.id;
};
const now = ref(Date.now());
const problem = ref<string | null>(null);
const busy = ref<string | null>(null);

const ICON: Record<OfficeDocumentKind, string> = { document: "description", spreadsheet: "table_chart", slides: "slideshow" };
const KIND_KEY: Record<OfficeDocumentKind, string> = { document: "office.kindDocument", spreadsheet: "office.kindSpreadsheet", slides: "office.kindSlides" };
// A note is the end of a reply, written as Markdown; the list shows it as a line of plain text.
const plainNote = (note: string): string =>
  note
    .replace(/[*_`#]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const PROBLEM_KEY = { full: "office.docsFull", failed: "office.docsOpenFailed" } as const;

const props = defineProps<{
  /** Asks before a document is taken off the list; the browser's own dialog unless told otherwise. */
  confirm?: (message: string) => boolean;
}>();

onMounted(() => {
  // Reached by its own address or by choice: the office's start is no longer to be decided.
  officeStartDecided();
  now.value = Date.now();
  void load();
});

// False once the user leaves the documents, another conversation being chosen from the bar for example: what is
// still being asked for from here must not take the screen then.
let shown = true;
onUnmounted(() => {
  shown = false;
});

async function choose(doc: OfficeDocumentRow): Promise<void> {
  if (busy.value !== null) return;
  busy.value = doc.id;
  problem.value = null;
  const outcome = await open(doc, () => shown);
  busy.value = null;
  if (outcome === "full" || outcome === "failed") problem.value = t(PROBLEM_KEY[outcome]);
  else if (outcome !== "dropped" && shown) emit("close");
}

// Something new is asked for in a conversation nothing has been said in: the one on screen when it
// is unused, else a new one. With no room for another, the one on screen is where it is asked.
// Dropped when the user leaves the documents before the list of conversations has been read.
async function makeNew(): Promise<void> {
  if (busy.value !== null) return;
  busy.value = "";
  await startNew(() => shown);
  busy.value = null;
  if (shown) emit("close");
}

// An example chosen in the guide: its request waits in the chat's message box.
async function startFrom(request: string): Promise<void> {
  if (busy.value !== null) return;
  busy.value = "";
  problem.value = null;
  const outcome = await startRequest(request, () => shown);
  busy.value = null;
  // Dropped (no office to start it in yet): nothing waits in the chat, so the examples stay to choose again.
  if (outcome === "full") problem.value = t("office.docsFull");
  else if (outcome === "ready" && shown) emit("close");
}

async function removeFromList(doc: OfficeDocumentRow): Promise<void> {
  if (busy.value !== null) return;
  const ask = props.confirm ?? ((message: string) => window.confirm(message));
  if (!ask(t("office.docsRemoveConfirm", { title: doc.title }))) return;
  busy.value = doc.id;
  problem.value = null;
  const removed = await remove(doc);
  busy.value = null;
  if (!removed) problem.value = t("office.docsRemoveFailed");
}
</script>

<template>
  <section data-testid="office-documents" class="fixed inset-x-0 bottom-0 top-10 z-[55] overflow-y-auto bg-base font-sans text-fg" @keydown.esc="emit('close')">
    <div class="mx-auto flex max-w-[760px] flex-col gap-3 px-6 py-8">
      <div class="flex items-center gap-3">
        <h1 class="m-0 flex-auto text-[20px] font-semibold">{{ t("office.docsHeading") }}</h1>
        <button
          type="button"
          data-testid="office-documents-new"
          class="flex cursor-pointer items-center gap-1 rounded border border-border bg-transparent px-3 py-1 text-[13px] text-fg hover:bg-hover"
          :data-tip="t('office.docsNewTip')"
          :disabled="busy !== null"
          @click="makeNew"
        >
          <span class="material-symbols-outlined text-[18px]" aria-hidden="true">add</span>
          <span>{{ t("office.docsNew") }}</span>
        </button>
      </div>
      <p v-if="problem" data-testid="office-documents-problem" role="alert" class="m-0 rounded border border-border px-3 py-2 text-[13px]">{{ problem }}</p>
      <p v-if="status === 'loading' && documents.length === 0" class="m-0 text-[13px] text-dim">{{ t("office.docsLoading") }}</p>
      <p v-else-if="status === 'failed'" data-testid="office-documents-failed" class="m-0 text-[13px] text-dim">{{ t("office.docsFailed") }}</p>
      <p v-else-if="documents.length === 0" data-testid="office-documents-none" class="m-0 text-[13px] text-dim">{{ t("office.docsNone") }}</p>
      <!-- Cards only once the list is known to be empty: a list still being read is not one. -->
      <OfficeGuide place="documents" :empty="status === 'ready' && documents.length === 0" :disabled="busy !== null" @start="startFrom" />
      <ul class="m-0 flex list-none flex-col gap-2 p-0">
        <li
          v-for="doc in documents"
          :key="doc.id"
          data-testid="office-document-row"
          class="flex flex-col rounded border border-border bg-panel"
          :class="busy === doc.id ? 'opacity-60' : ''"
        >
          <div class="flex items-stretch">
            <button
              type="button"
              data-testid="office-document-open"
              class="flex min-w-0 flex-auto cursor-pointer items-center gap-4 border-0 bg-transparent px-4 py-3 text-left text-fg hover:bg-hover disabled:cursor-default"
              :disabled="busy !== null"
              @click="choose(doc)"
            >
              <!-- Large: the kind is what a person looks for first in a list of their documents. -->
              <span data-testid="office-document-icon" class="material-symbols-outlined flex-none text-[40px] leading-none text-dim" aria-hidden="true">{{
                ICON[doc.kind]
              }}</span>
              <span class="flex min-w-0 flex-auto flex-col gap-0.5">
                <span class="truncate text-[14px] font-medium">{{ doc.title }}</span>
                <span class="text-[11px] text-dim">{{ t(KIND_KEY[doc.kind]) }} · {{ agoIn(locale, doc.updatedAt, now) }}</span>
                <span v-if="doc.note" class="line-clamp-2 text-[12px] text-dim">{{ plainNote(doc.note) }}</span>
              </span>
            </button>
            <button
              type="button"
              data-testid="office-document-versions-toggle"
              class="flex flex-none cursor-pointer items-center border-0 border-l border-border bg-transparent px-3 text-dim hover:bg-hover hover:text-fg"
              :aria-expanded="versionsOf === doc.id"
              :aria-label="t('office.versionsOf', { title: doc.title })"
              :data-tip="t('office.versionsOf', { title: doc.title })"
              @click="toggleVersions(doc)"
            >
              <span class="material-symbols-outlined text-[20px]" aria-hidden="true">history</span>
            </button>
            <button
              type="button"
              data-testid="office-document-remove"
              class="flex flex-none cursor-pointer items-center border-0 border-l border-border bg-transparent px-3 text-dim hover:bg-hover hover:text-fg disabled:cursor-default"
              :disabled="busy !== null"
              :aria-label="t('office.docsRemove', { title: doc.title })"
              :data-tip="t('office.docsRemove', { title: doc.title })"
              @click="removeFromList(doc)"
            >
              <span class="material-symbols-outlined text-[20px]" aria-hidden="true">delete</span>
            </button>
          </div>
          <OfficeDocumentVersions v-if="versionsOf === doc.id" :title="doc.title" :list="() => versions(doc)" :restore="(n) => restore(doc, n)" />
        </li>
      </ul>
    </div>
  </section>
</template>

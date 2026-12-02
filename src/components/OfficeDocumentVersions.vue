<script setup lang="ts">
// A document's versions, under its row in the Documents screen: when each was made and by whom, and
// putting an earlier one back. Restoring writes it to the file as a new version, so the one it
// replaces can be gone back to as well.
import { onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { OfficeVersionRow } from "../../common/officeDocuments";
import { agoIn } from "./officeCell";

const props = defineProps<{
  title: string;
  list: () => Promise<OfficeVersionRow[] | null>;
  restore: (n: number) => Promise<boolean>;
}>();

const { t, locale } = useI18n();
const rows = ref<OfficeVersionRow[] | null>(null);
const status = ref<"loading" | "ready" | "failed">("loading");
const busy = ref<number | null>(null);
const outcome = ref<{ n: number; ok: boolean } | null>(null);
const now = ref(Date.now());

async function read(): Promise<void> {
  const listed = await props.list();
  rows.value = listed;
  status.value = listed ? "ready" : "failed";
  now.value = Date.now();
}

onMounted(() => void read());

async function putBack(n: number): Promise<void> {
  if (busy.value !== null) return;
  busy.value = n;
  outcome.value = null;
  const ok = await props.restore(n);
  busy.value = null;
  outcome.value = { n, ok };
  if (ok) await read();
}
</script>

<template>
  <div data-testid="office-document-versions" class="border-t border-border px-4 py-2 text-[12px]" :aria-label="t('office.versionsOf', { title })" role="group">
    <p v-if="status === 'loading'" class="m-0 text-dim">{{ t("office.docsLoading") }}</p>
    <p v-else-if="status === 'failed'" data-testid="office-versions-failed" class="m-0 text-dim">{{ t("office.versionsFailed") }}</p>
    <ul v-else class="m-0 flex list-none flex-col p-0">
      <li v-for="(version, index) in rows" :key="version.n" data-testid="office-version-row" class="flex items-center gap-3 py-1">
        <span class="w-10 flex-none font-mono text-dim">v{{ version.n }}</span>
        <span class="flex-auto text-dim"
          >{{ agoIn(locale, version.at, now) }} · {{ t(version.by === "user" ? "office.versionByYou" : "office.versionByAgent") }}</span
        >
        <span v-if="index === 0" data-testid="office-version-current" class="text-dim">{{ t("office.versionCurrent") }}</span>
        <button
          v-else
          type="button"
          data-testid="office-version-restore"
          class="cursor-pointer rounded border border-border bg-transparent px-2 py-0.5 text-[12px] text-fg hover:bg-hover disabled:cursor-default disabled:opacity-60"
          :disabled="busy !== null"
          @click="putBack(version.n)"
        >
          {{ t("office.versionRestore") }}
        </button>
      </li>
    </ul>
    <p v-if="outcome" data-testid="office-version-outcome" :role="outcome.ok ? 'status' : 'alert'" class="m-0 mt-1 text-dim">
      {{ t(outcome.ok ? "office.versionRestored" : "office.versionRestoreFailed", { n: outcome.n }) }}
    </p>
  </div>
</template>

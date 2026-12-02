<script setup lang="ts">
// The Canvas's Apps list (#3741): open an app on this cell's Canvas by hand. It calls the same route
// `mulmoterminal app` does, so the session's restriction and the refused tools hold here too, and the
// card arrives on the Canvas the way an agent's does.
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { appArguments, appFormFields, emptyValues, type AppField, type AppFormValues } from "../utils/appForm";
import { appEntriesFrom, type AppEntry } from "../utils/appEntries";
import { isRecord } from "../../common/isRecord";
import { isUnknownArray } from "../../common/isUnknownArray";
import { jsonBody } from "../jsonBody";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { filePickerOpen, pickPaths } from "../composables/pickPaths";

const props = defineProps<{ sessionId: string }>();
const emit = defineEmits<{ close: []; opened: [] }>();
const { t } = useI18n();

// An app can take a while to draw (a generated image); the route answers when it has.
const CALL_TIMEOUT_MS = 120_000;

const apps = ref<AppEntry[] | null>(null);
const loadError = ref<string | null>(null);
const chooseError = ref<string | null>(null);
const chosen = ref<AppEntry | null>(null);
const fields = ref<AppField[]>([]);
const values = ref<AppFormValues>({});
const formError = ref<string | null>(null);
const running = ref(false);

const errorOf = (body: Record<string, unknown>, status: number): string => (typeof body.error === "string" ? body.error : `HTTP ${status}`);
const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

// Bumped by every load, choice and cell change: an answer that arrives after another request started,
// or after the cell changed, is for a list or a form no longer on screen.
let generation = 0;

async function getJson(url: string): Promise<Record<string, unknown>> {
  const res = await fetchWithTimeout(url);
  const body = await jsonBody(res);
  if (!res.ok) throw new Error(errorOf(body, res.status));
  return body;
}

async function loadApps(sessionId: string): Promise<void> {
  const mine = ++generation;
  apps.value = null;
  loadError.value = null;
  try {
    // The session's own list: the server cuts it to what a call for this cell would accept.
    const body = await getJson(`/api/apps?sessionId=${encodeURIComponent(sessionId)}`);
    if (mine === generation) apps.value = appEntriesFrom(isUnknownArray(body.apps) ? body.apps : []);
  } catch (err) {
    if (mine === generation) loadError.value = messageOf(err);
  }
}

async function choose(app: AppEntry): Promise<void> {
  const mine = ++generation;
  chooseError.value = null;
  formError.value = null;
  try {
    const body = await getJson(`/api/apps/${encodeURIComponent(app.name)}`);
    if (mine !== generation) return;
    fields.value = appFormFields(body.parameters);
    values.value = emptyValues(fields.value);
    chosen.value = app;
  } catch (err) {
    if (mine === generation) chooseError.value = t("appLauncher.describeFailed", { app: app.name, error: messageOf(err) });
  }
}

function back(): void {
  ++generation;
  chosen.value = null;
  formError.value = null;
  chooseError.value = null;
}

// A different cell is a different Canvas: what was half-filled for the last one is not for this one,
// and its list may differ (a cell limited to some groups).
watch(
  () => props.sessionId,
  (sessionId) => {
    back();
    void loadApps(sessionId);
  },
  { immediate: true },
);

async function pickInto(field: AppField): Promise<void> {
  const picked = await pickPaths();
  if (picked.error !== null) formError.value = picked.error;
  const [path] = picked.paths;
  if (path !== undefined) values.value = { ...values.value, [field.name]: path };
}

const checkedOf = (event: Event): boolean => event.target instanceof HTMLInputElement && event.target.checked;
const valueOf = (event: Event): string => {
  const { target } = event;
  return target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement ? target.value : "";
};

function setValue(name: string, value: string | boolean): void {
  values.value = { ...values.value, [name]: value };
}

const textOf = (body: Record<string, unknown>): string =>
  (isUnknownArray(body.content) ? body.content : []).flatMap((part) => (isRecord(part) && typeof part.text === "string" ? [part.text] : [])).join("\n");

async function callApp(app: AppEntry, args: Record<string, unknown>): Promise<void> {
  const res = await fetchWithTimeout(
    "/api/apps/call",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId: props.sessionId, toolName: app.name, arguments: args }),
    },
    CALL_TIMEOUT_MS,
  );
  const body = await jsonBody(res);
  if (!res.ok) throw new Error(errorOf(body, res.status));
  if (body.isError === true) throw new Error(textOf(body) || app.name);
}

async function run(): Promise<void> {
  const app = chosen.value;
  if (app === null || running.value) return;
  const built = appArguments(fields.value, values.value);
  if (!built.ok) {
    formError.value = t(`appLauncher.problem.${built.problem}`, { field: built.field });
    return;
  }
  formError.value = null;
  running.value = true;
  try {
    await callApp(app, built.args);
    emit("opened");
  } catch (err) {
    formError.value = t("appLauncher.failed", { error: messageOf(err) });
  } finally {
    running.value = false;
  }
}

const inputClass = "w-full rounded border border-border bg-deep px-2 py-1 text-[13px] text-fg";
const hasFields = computed(() => fields.value.length > 0);
</script>

<template>
  <div data-testid="app-launcher" class="mb-4 rounded border border-border bg-panel p-3 text-[13px]">
    <div class="flex items-center justify-between">
      <span class="font-semibold text-fg">{{ chosen ? chosen.name : t("appLauncher.title") }}</span>
      <div class="flex items-center gap-2">
        <button v-if="chosen" type="button" data-testid="app-launcher-back" class="cursor-pointer border-0 bg-transparent text-dim hover:text-fg" @click="back">
          {{ t("appLauncher.back") }}
        </button>
        <button
          type="button"
          data-testid="app-launcher-close"
          class="cursor-pointer border-0 bg-transparent text-dim hover:text-fg"
          :aria-label="t('appLauncher.close')"
          @click="emit('close')"
        >
          <span class="material-symbols-outlined text-[15px]" aria-hidden="true">close</span>
        </button>
      </div>
    </div>

    <template v-if="chosen === null">
      <p class="mt-1 text-dim">{{ t("appLauncher.intro") }}</p>
      <p v-if="chooseError" data-testid="app-launcher-error" class="mt-2 text-err">{{ chooseError }}</p>
      <p v-if="loadError" data-testid="app-launcher-error" class="mt-2 text-err">{{ t("appLauncher.loadFailed", { error: loadError }) }}</p>
      <p v-else-if="apps === null" class="mt-2 text-dim">{{ t("appLauncher.loading") }}</p>
      <p v-else-if="apps.length === 0" class="mt-2 text-dim">{{ t("appLauncher.none") }}</p>
      <ul v-else class="mt-2 list-none space-y-1 pl-0">
        <li v-for="app in apps" :key="app.name">
          <button
            type="button"
            :data-testid="`app-launcher-app-${app.name}`"
            class="w-full cursor-pointer rounded border-0 bg-transparent px-1 py-0.5 text-left hover:bg-subtle"
            @click="choose(app)"
          >
            <code class="rounded-[4px] bg-subtle px-[5px] py-px text-fg">{{ app.name }}</code>
            <span class="ml-1 text-[11px] uppercase tracking-[0.05em] text-muted">{{ app.group }}</span>
            <span v-if="app.summary" class="block text-dim">{{ app.summary }}</span>
          </button>
        </li>
      </ul>
    </template>

    <form v-else class="mt-2 space-y-3" @submit.prevent="run">
      <p v-if="!hasFields" class="text-dim">{{ t("appLauncher.noArguments") }}</p>
      <label v-for="field in fields" :key="field.name" class="block">
        <span class="font-medium text-fg">{{ field.name }}</span>
        <span v-if="field.required" class="ml-1 text-[11px] text-muted">{{ t("appLauncher.required") }}</span>
        <span v-if="field.kind === 'json'" class="ml-1 text-[11px] text-muted">{{ t("appLauncher.jsonHint") }}</span>
        <span v-if="field.description" class="block text-[12px] text-dim">{{ field.description }}</span>
        <input
          v-if="field.kind === 'boolean'"
          type="checkbox"
          :data-testid="`app-field-${field.name}`"
          class="mt-1"
          :checked="values[field.name] === true"
          @change="setValue(field.name, checkedOf($event))"
        />
        <select
          v-else-if="field.kind === 'choice'"
          :data-testid="`app-field-${field.name}`"
          :class="['mt-1', inputClass]"
          :value="values[field.name]"
          @change="setValue(field.name, valueOf($event))"
        >
          <option value=""></option>
          <option v-for="choice in field.choices" :key="choice" :value="choice">{{ choice }}</option>
        </select>
        <textarea
          v-else-if="field.kind === 'json'"
          :data-testid="`app-field-${field.name}`"
          :class="['mt-1 font-mono', inputClass]"
          rows="4"
          :placeholder="field.emptyObject ? '{}' : ''"
          :value="String(values[field.name] ?? '')"
          @input="setValue(field.name, valueOf($event))"
        />
        <span v-else class="mt-1 flex gap-2">
          <input
            :type="field.kind === 'number' || field.kind === 'integer' ? 'number' : 'text'"
            :data-testid="`app-field-${field.name}`"
            :class="inputClass"
            :value="String(values[field.name] ?? '')"
            @input="setValue(field.name, valueOf($event))"
          />
          <button
            v-if="field.kind === 'path'"
            type="button"
            :data-testid="`app-field-${field.name}-pick`"
            class="shrink-0 cursor-pointer rounded border border-border bg-subtle px-2 text-fg hover:bg-deep"
            :disabled="filePickerOpen"
            @click="pickInto(field)"
          >
            {{ t("appLauncher.chooseFile") }}
          </button>
        </span>
      </label>
      <p v-if="formError" data-testid="app-launcher-error" class="text-err">{{ formError }}</p>
      <button
        type="submit"
        data-testid="app-launcher-run"
        class="cursor-pointer rounded border-0 bg-accent px-3 py-1 font-medium text-white disabled:cursor-default disabled:opacity-60"
        :disabled="running"
      >
        {{ running ? t("appLauncher.running") : t("appLauncher.run") }}
      </button>
    </form>
  </div>
</template>

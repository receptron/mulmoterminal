// Two documents opened close together in one conversation: its tab is named after the one shown last (#4269).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { effectScope, ref, type EffectScope } from "vue";
import { i18n } from "../../../src/i18n";
import { router } from "../../../src/router/index";
import { officeMode } from "../../../src/composables/officeMode";
import { bindOfficeGrid } from "../../../src/composables/officeChats";
import { forgetOpenedIn } from "../../../src/composables/officeOpenedIn";
import type { GridState } from "../../../src/components/gridTabs";
import OfficeDocuments from "../../../src/components/OfficeDocuments.vue";
import OfficeDocumentTabs from "../../../src/components/OfficeDocumentTabs.vue";

const WORKSPACE = "/home/me/mulmoclaude";
const row = (id: string) => ({ id, title: id, kind: "document", updatedAt: 1, versions: 1, note: null, notes: [], sessions: ["s1"] });
const plugins = [i18n, router];
const answers = new Map<string, (shownAt: number) => void>();
let scope: EffectScope;

const answerFor = async (url: string, init?: RequestInit): Promise<unknown> => {
  if (init?.method === "POST")
    return { ok: true, shownAt: await new Promise<number>((resolve) => answers.set(url.includes("/first/") ? "first" : "second", resolve)) };
  return url.endsWith("/conversations") ? { open: "s1", closed: [] } : { documents: [row("first"), row("second")] };
};

beforeEach(async () => {
  forgetOpenedIn();
  answers.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => new Response(JSON.stringify(await answerFor(String(input), init)))),
  );
  await router.push("/office");
  scope = effectScope();
  const state = ref<GridState>({ cells: [{ uid: 1, id: "c1", session: "s1", cwd: WORKSPACE }], nextUid: 2, page: 0, expanded: 1, sortMode: "manual" });
  scope.run(() => bindOfficeGrid(state, ref(WORKSPACE), () => undefined));
});
afterEach(async () => {
  scope.stop();
  vi.unstubAllGlobals();
  await router.push("/terminals");
  officeMode.value = false;
});

/** Opened, and the documents left before the answer. */
const openAndLeave = async (nth: number): Promise<void> => {
  const wrapper = mount(OfficeDocuments, { global: { plugins } });
  await flushPromises();
  await wrapper.findAll('[data-testid="office-document-open"]')[nth]?.trigger("click");
  await flushPromises();
  wrapper.unmount();
};

const tabTitle = async (): Promise<string> => {
  const tabs = mount(OfficeDocumentTabs, { props: { statuses: {}, inBackground: {} }, global: { plugins } });
  await flushPromises();
  const title = tabs.find('[data-testid="office-document-tab-title"]').text();
  tabs.unmount();
  return title;
};

it.each([
  { shown: ["first", "second"], answered: ["first", "second"], named: "second" },
  { shown: ["first", "second"], answered: ["second", "first"], named: "second" },
  { shown: ["second", "first"], answered: ["second", "first"], named: "first" },
  { shown: ["second", "first"], answered: ["first", "second"], named: "first" },
])("shown $shown, answered $answered: named $named", async ({ shown, answered, named }) => {
  await openAndLeave(0);
  await openAndLeave(1);
  for (const id of answered) {
    answers.get(id)?.(100 + shown.indexOf(id));
    await flushPromises();
  }
  expect(await tabTitle()).toBe(named);
});

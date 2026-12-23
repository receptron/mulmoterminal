// Documents opened close together in one conversation: its tab is named after the one shown last (#4269).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { effectScope, ref, type EffectScope } from "vue";
import { i18n } from "../../../src/i18n";
import { router } from "../../../src/router/index";
import { officeMode } from "../../../src/composables/officeMode";
import { bindOfficeGrid } from "../../../src/composables/officeChats";
import { forgetOpenedIn, officeOpenedIn, officeOpens } from "../../../src/composables/officeOpenedIn";
import type { GridState } from "../../../src/components/gridTabs";
import OfficeDocuments from "../../../src/components/OfficeDocuments.vue";
import OfficeDocumentTabs from "../../../src/components/OfficeDocumentTabs.vue";

const WORKSPACE = "/home/me/mulmoclaude";
/** The time of day, as the server gives it: a time in other units would lose to it or win over every edit. */
const CHANGED_AT = Date.UTC(2026, 0, 1);
const row = (id: string) => ({ id, title: id, kind: "document", updatedAt: CHANGED_AT, versions: 1, note: null, notes: [], sessions: ["s1"] });
const plugins = [i18n, router];
/** The opens on their way, in the order asked for. */
const pending: ((answer: Response) => void)[] = [];
let scope: EffectScope;

const answerFor = (url: string, init?: RequestInit): Response | Promise<Response> => {
  if (init?.method === "POST") return new Promise((resolve) => pending.push(resolve));
  return Response.json(url.endsWith("/conversations") ? { open: "s1", closed: [] } : { documents: [row("first"), row("second")] });
};

beforeEach(async () => {
  forgetOpenedIn();
  pending.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => answerFor(String(input), init)),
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

const ROWS = ["first", "second"];
const answer = async (nth: number, response: Response): Promise<void> => {
  pending[nth]?.(response);
  await flushPromises();
};

it.each([
  { opened: ["first", "second"], shown: [1, 2], answered: [0, 1], named: "second" },
  { opened: ["first", "second"], shown: [1, 2], answered: [1, 0], named: "second" },
  { opened: ["first", "second"], shown: [2, 1], answered: [0, 1], named: "first" },
  { opened: ["first", "second"], shown: [2, 1], answered: [1, 0], named: "first" },
  { opened: ["first", "second", "first"], shown: [1, 2, 3], answered: [2, 1, 0], named: "first" },
  { opened: ["second", "first", "second"], shown: [1, 2, 3], answered: [2, 0, 1], named: "second" },
])("opened $opened, shown at $shown, answered $answered: named $named", async ({ opened, shown, answered, named }) => {
  for (const id of opened) await openAndLeave(ROWS.indexOf(id));
  for (const nth of answered) await answer(nth, Response.json({ ok: true, shownAt: CHANGED_AT + (shown[nth] ?? 0) }));
  expect(officeOpenedIn().get("s1")?.get(named)).toBe(CHANGED_AT + shown.length);
  expect(await tabTitle()).toBe(named);
});

it("does not take the browser's clock for an answer that breaks off", async () => {
  await openAndLeave(0);
  await openAndLeave(1);
  const opens = officeOpens();
  await answer(0, new Response("{", { status: 200 }));
  // Counted all the same: the list of documents is read again on it.
  expect(officeOpens()).toBe(opens + 1);
  expect(officeOpenedIn().get("s1")?.has("first") ?? false).toBe(false);
  await answer(1, Response.json({ ok: true, shownAt: CHANGED_AT + 1 }));
  // Ahead of the server, whose time of day is that of the documents here.
  expect(Date.now()).toBeGreaterThan(CHANGED_AT + 1);
  expect(await tabTitle()).toBe("second");
});

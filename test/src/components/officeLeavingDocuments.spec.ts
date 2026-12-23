// Choosing a conversation in the bar while a document is still opening: the real bar, documents and router together (#4256).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import { i18n } from "../../../src/i18n";
import { router } from "../../../src/router/index";
import { officeMode } from "../../../src/composables/officeMode";
import { bindOfficeGrid } from "../../../src/composables/officeChats";
import type { GridState } from "../../../src/components/gridTabs";
import OfficeBar from "../../../src/components/OfficeBar.vue";
import OfficeDocumentsPlace from "../../../src/components/OfficeDocumentsPlace.vue";

const WORKSPACE = "/home/me/mulmoclaude";
const DOC = { id: "d1", title: "Plan", kind: "document", updatedAt: 1, versions: 1, note: null, notes: [], sessions: ["s-doc"] };
const chat = (id: string) => ({ id, title: id, mtime: 1 });
let answer: () => void;
let occupancy: Promise<void>;

const answerFor = async (url: string): Promise<unknown> => {
  if (url.endsWith("/conversations")) return { open: "s-doc", closed: [] };
  if (url.includes("/api/office/documents")) return { documents: [DOC] };
  if (!url.includes("/occupancy")) return { sessions: ["s1", "s-b", "s-doc"].map(chat), cwd: WORKSPACE };
  await occupancy;
  return { id: "s-doc", attached: false, runningKey: null };
};

beforeEach(() => {
  occupancy = new Promise((resolve) => (answer = resolve));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => new Response(JSON.stringify(await answerFor(String(input))))),
  );
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await router.push("/terminals");
  officeMode.value = false;
});

const showOffice = async () => {
  await router.push("/office/documents");
  const cells = ["s1", "s-b"].map((session, n) => ({ uid: n + 1, id: `c${n + 1}`, session, cwd: WORKSPACE }));
  const state = ref<GridState>({ cells, nextUid: 3, page: 0, expanded: 1, sortMode: "manual" });
  const Office = defineComponent({
    setup() {
      bindOfficeGrid(state, ref(WORKSPACE), () => undefined);
      return () => [h(OfficeBar), h(OfficeDocumentsPlace)];
    },
  });
  const wrapper = mount(Office, { global: { plugins: [i18n, router] } });
  await flushPromises();
  await wrapper.find('[data-testid="office-document-open"]').trigger("click");
  await vi.waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes("/occupancy"))).toBe(true));
  return { wrapper, state };
};

const onScreen = (state: GridState): string | null | undefined => state.cells.find((cell) => cell.uid === state.expanded)?.session;

it("keeps the conversation chosen in the bar on screen once the server answers", async () => {
  const { wrapper, state } = await showOffice();
  await wrapper.find('[data-testid="office-chats-btn"]').trigger("click");
  await flushPromises();
  const row = wrapper.findAll('[data-testid="office-chat-row"]').find((each) => each.text().includes("s-b"));
  // The soonest a browser can deliver it: the task after the press, whose own promises, the navigation's too, have settled.
  const delivered = new Promise<void>((resolve) => setTimeout(() => resolve(answer()), 0));
  void row?.trigger("click");
  await delivered;
  await flushPromises();
  expect(router.currentRoute.value.name).toBe("office");
  expect(onScreen(state.value)).toBe("s-b");
  expect(state.value.cells).toHaveLength(2);
  wrapper.unmount();
});

it("shows the document's conversation when the user waits for it", async () => {
  const { wrapper, state } = await showOffice();
  answer();
  await flushPromises();
  await vi.waitFor(() => expect(router.currentRoute.value.name).toBe("office"));
  expect(onScreen(state.value)).toBe("s-doc");
  wrapper.unmount();
});

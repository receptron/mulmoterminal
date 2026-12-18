// The office's document tabs: shown above its chat, choosing one shows that conversation, closing one
// closes it, and the list is read again when a conversation's turn ends.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { effectScope, ref, type EffectScope, type Ref } from "vue";
import { i18n } from "../../../src/i18n";
import { router } from "../../../src/router/index";
import { officeMode } from "../../../src/composables/officeMode";
import { bindOfficeGrid } from "../../../src/composables/officeChats";
import { forgetOpenedIn, noteOpenedIn } from "../../../src/composables/officeOpenedIn";
import type { AttentionStatus } from "../../../src/components/attentionStatus";
import type { Cell, GridState } from "../../../src/components/gridTabs";
import type { OfficeDocumentRow } from "../../../common/officeDocuments";

const OfficeDocumentTabs = (await import("../../../src/components/OfficeDocumentTabs.vue")).default;

const WORKSPACE = "/home/me/mulmoclaude";
const cell = (uid: number, session: string | null): Cell => ({ uid, id: `c${uid}`, session, cwd: WORKSPACE });
const doc = (id: string, title: string, sessions: string[], updatedAt = 1): OfficeDocumentRow => ({
  id,
  title,
  kind: "document",
  updatedAt,
  versions: 1,
  note: null,
  notes: [],
  sessions,
});

let scope: EffectScope;
let state: Ref<GridState>;
let closed: number[];
let documents: OfficeDocumentRow[];
let reads: number;
let wrapper: VueWrapper | null;

function bindGrid(cells: Cell[], expanded: number | null): void {
  state = ref<GridState>({ cells, nextUid: cells.length + 1, page: 0, expanded, sortMode: "manual" });
  scope = effectScope();
  scope.run(() => bindOfficeGrid(state, ref(WORKSPACE), (uid) => void closed.push(uid)));
}

async function showAt(path: string, statuses: Record<number, AttentionStatus> = {}): Promise<VueWrapper> {
  await router.push(path);
  wrapper = mount(OfficeDocumentTabs, { props: { statuses }, global: { plugins: [i18n, router] } });
  await flushPromises();
  return wrapper;
}
const tabTitles = (w: VueWrapper): string[] => w.findAll('[data-testid="office-document-tab-title"]').map((title) => title.text());

beforeEach(() => {
  closed = [];
  documents = [];
  reads = 0;
  wrapper = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      reads += 1;
      return new Response(JSON.stringify({ documents }));
    }),
  );
});
afterEach(async () => {
  wrapper?.unmount();
  scope.stop();
  forgetOpenedIn();
  vi.unstubAllGlobals();
  await router.push("/terminals");
  officeMode.value = false;
});

describe("OfficeDocumentTabs", () => {
  it("shows one tab per conversation about a document, and marks the one on screen", async () => {
    documents = [doc("a", "Budget", ["s1"]), doc("b", "Report", ["s2"])];
    bindGrid([cell(1, "s1"), cell(2, "s2"), cell(3, "plain")], 2);
    const w = await showAt("/office");
    expect(tabTitles(w)).toEqual(["Budget", "Report"]);
    const current = w.findAll('[data-testid="office-document-tab"]').map((tab) => tab.attributes("aria-current") ?? null);
    expect(current).toEqual([null, "page"]);
  });

  it("is not shown on the documents list, nor with no document conversation", async () => {
    documents = [doc("a", "Budget", ["s1"])];
    bindGrid([cell(1, "s1")], 1);
    expect((await showAt("/office/documents")).find('[data-testid="office-document-tabs"]').exists()).toBe(false);
    wrapper?.unmount();
    documents = [];
    expect((await showAt("/office")).find('[data-testid="office-document-tabs"]').exists()).toBe(false);
  });

  it("does not read the documents outside the office", async () => {
    bindGrid([cell(1, "s1")], 1);
    await showAt("/terminals");
    expect(reads).toBe(0);
  });

  it("shows a tab's conversation when it is chosen", async () => {
    documents = [doc("a", "Budget", ["s1"]), doc("b", "Report", ["s2"])];
    bindGrid([cell(1, "s1"), cell(2, "s2")], 2);
    const w = await showAt("/office");
    await w.findAll('[data-testid="office-document-tab"]')[0]?.trigger("click");
    expect(state.value.expanded).toBe(1);
    expect(closed).toEqual([]);
  });

  it("closes a tab's conversation through the grid", async () => {
    documents = [doc("a", "Budget", ["s1"]), doc("b", "Report", ["s2"])];
    bindGrid([cell(1, "s1"), cell(2, "s2")], 2);
    const w = await showAt("/office");
    await w.findAll('[data-testid="office-document-tab-close"]')[0]?.trigger("click");
    expect(closed).toEqual([1]);
    expect(state.value.expanded).toBe(2);
  });

  it("names a tab after the document opened in it on this page", async () => {
    documents = [doc("a", "Budget", ["s1"], 10), doc("b", "Report", ["s1"], 20)];
    bindGrid([cell(1, "s1")], 1);
    const w = await showAt("/office");
    expect(tabTitles(w)).toEqual(["Report"]);
    noteOpenedIn("s1", "a", 30);
    await flushPromises();
    expect(tabTitles(w)).toEqual(["Budget"]);
  });

  it("reads the list again when a conversation's turn ends, so a document the agent made gets its tab", async () => {
    bindGrid([cell(1, "s1")], 1);
    const w = await showAt("/office", { 1: "working" });
    expect(tabTitles(w)).toEqual([]);
    documents = [doc("a", "Made by the agent", ["s1"])];
    const before = reads;
    await w.setProps({ statuses: { 1: "idle" } });
    await flushPromises();
    expect(reads).toBe(before + 1);
    expect(tabTitles(w)).toEqual(["Made by the agent"]);
  });

  it("does not read the list again on a status change that is not a turn ending", async () => {
    documents = [doc("a", "Budget", ["s1"])];
    bindGrid([cell(1, "s1")], 1);
    const w = await showAt("/office", { 1: "idle" });
    const before = reads;
    await w.setProps({ statuses: { 1: "working" } });
    await flushPromises();
    expect(reads).toBe(before);
  });
});

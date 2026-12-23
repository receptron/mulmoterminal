// The office's document tabs: shown above its chat, choosing one shows that conversation, closing one
// closes it, and the list is read again when a conversation's turn ends.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { effectScope, ref, type EffectScope, type Ref } from "vue";
import { i18n } from "../../../src/i18n";
import { router } from "../../../src/router/index";
import { officeMode } from "../../../src/composables/officeMode";
import { officeChoices } from "../../../src/composables/officeBarState";
import { officeDocumentsChanged } from "../../../src/composables/officeChatStart";
import { bindOfficeGrid } from "../../../src/composables/officeChats";
import { forgetOpenedIn, noteOpenedIn } from "../../../src/composables/officeOpenedIn";
import type { AttentionStatus } from "../../../src/components/attentionStatus";
import { closeCell, type Cell, type GridState } from "../../../src/components/gridTabs";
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
/** Held reads: each answers with the rows current when its gate opens, so two can be answered out of order. */
let gates: (() => void)[] | null;
let wrapper: VueWrapper | null;

function bindGrid(cells: Cell[], expanded: number | null): void {
  state = ref<GridState>({ cells, nextUid: cells.length + 1, page: 0, expanded, sortMode: "manual" });
  scope = effectScope();
  scope.run(() =>
    bindOfficeGrid(state, ref(WORKSPACE), (uid) => {
      closed.push(uid);
      state.value = closeCell(state.value, uid);
    }),
  );
}

async function showAt(path: string, statuses: Record<number, AttentionStatus> = {}, inBackground: Record<number, boolean> = {}): Promise<VueWrapper> {
  await router.push(path);
  wrapper = mount(OfficeDocumentTabs, { props: { statuses, inBackground }, global: { plugins: [i18n, router] } });
  await flushPromises();
  return wrapper;
}
const tabTitles = (w: VueWrapper): string[] => w.findAll('[data-testid="office-document-tab-title"]').map((title) => title.text());

beforeEach(() => {
  closed = [];
  documents = [];
  reads = 0;
  gates = null;
  wrapper = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      reads += 1;
      if (gates) await new Promise<void>((open) => gates?.push(open));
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

  // The grid's own choice after a close is the neighbour in its order, which can be any terminal.
  it("shows the next tab when the one on screen is closed, not the cell beside it on the grid", async () => {
    documents = [doc("a", "Budget", ["s1"]), doc("b", "Report", ["s3"])];
    bindGrid([cell(1, "s1"), { ...cell(2, "remote"), remoteHost: "box" }, cell(3, "s3")], 1);
    const w = await showAt("/office");
    await w.findAll('[data-testid="office-document-tab-close"]')[0]?.trigger("click");
    expect(closed).toEqual([1]);
    expect(state.value.expanded).toBe(3);
  });

  // Not the grid's neighbour (a remote terminal here): what the office shows on entry.
  it("shows another office conversation, even one still starting, when the last tab is closed", async () => {
    documents = [doc("a", "Budget", ["s1"])];
    bindGrid([cell(1, "s1"), { ...cell(2, "remote"), remoteHost: "box" }, { ...cell(3, null), autoStart: true }], 1);
    const w = await showAt("/office");
    await w.get('[data-testid="office-document-tab-close"]').trigger("click");
    expect(closed).toEqual([1]);
    expect(state.value.expanded).toBe(3);
  });

  it("starts a new conversation when the last office conversation is closed", async () => {
    documents = [doc("a", "Budget", ["s1"])];
    bindGrid([cell(1, "s1"), { ...cell(2, "remote"), remoteHost: "box" }], 1);
    const w = await showAt("/office");
    await w.get('[data-testid="office-document-tab-close"]').trigger("click");
    const shown = state.value.cells.find((each) => each.uid === state.value.expanded);
    expect(shown).toMatchObject({ cwd: WORKSPACE, session: null });
    expect(shown?.remoteHost).toBeUndefined();
    expect(router.currentRoute.value.path).toBe("/office");
  });

  it("counts choosing or closing a tab as the user's choice of conversation", async () => {
    documents = [doc("a", "Budget", ["s1"]), doc("b", "Report", ["s2"])];
    bindGrid([cell(1, "s1"), cell(2, "s2")], 2);
    const w = await showAt("/office");
    const before = officeChoices();
    await w.findAll('[data-testid="office-document-tab"]')[0]?.trigger("click");
    await w.findAll('[data-testid="office-document-tab-close"]')[1]?.trigger("click");
    expect(officeChoices()).toBe(before + 2);
  });

  it("reads the list again when a turn ends with background work still running", async () => {
    bindGrid([cell(1, "s1")], 1);
    const w = await showAt("/office", { 1: "working" });
    documents = [doc("a", "Made by the agent", ["s1"])];
    await w.setProps({ statuses: { 1: "working" }, inBackground: { 1: true } });
    await flushPromises();
    expect(tabTitles(w)).toEqual(["Made by the agent"]);
  });

  it("does not read again when two conversations swap places while one keeps working", async () => {
    documents = [doc("a", "Budget", ["s1"])];
    bindGrid([cell(1, "s1"), cell(2, "s2")], 1);
    const w = await showAt("/office", { 1: "idle", 2: "working" });
    const before = reads;
    state.value = { ...state.value, cells: [cell(2, "s2"), cell(1, "s1")] };
    await flushPromises();
    expect(reads).toBe(before);
    expect(w.findAll('[data-testid="office-document-tab"]')).toHaveLength(1);
  });

  it("reads the list again when an office conversation joins the grid, and gives it its tab", async () => {
    documents = [doc("a", "Budget", ["s1"])];
    bindGrid([cell(1, "s1")], 1);
    const w = await showAt("/office");
    expect(tabTitles(w)).toEqual(["Budget"]);
    documents = [doc("a", "Budget", ["s1"]), doc("b", "Report", ["s2"])];
    state.value = { ...state.value, cells: [...state.value.cells, cell(2, "s2")] };
    await flushPromises();
    expect(tabTitles(w)).toEqual(["Budget", "Report"]);
  });

  it("reads the list again when a conversation about a document has been started", async () => {
    documents = [];
    bindGrid([cell(1, "s1")], 1);
    const w = await showAt("/office");
    documents = [doc("a", "Budget", ["s1"])];
    officeDocumentsChanged();
    await flushPromises();
    expect(tabTitles(w)).toEqual(["Budget"]);
  });

  it("keeps the newest read's answer when an older one comes back after it", async () => {
    documents = [doc("a", "Old title", ["s1"])];
    bindGrid([cell(1, "s1")], 1);
    gates = [];
    const w = await showAt("/office");
    noteOpenedIn("s1", "a", Date.now());
    await flushPromises();
    expect(gates).toHaveLength(2);
    documents = [doc("a", "New title", ["s1"])];
    gates[1]?.();
    await flushPromises();
    documents = [doc("a", "Old title", ["s1"])];
    gates[0]?.();
    await flushPromises();
    expect(tabTitles(w)).toEqual(["New title"]);
  });
});

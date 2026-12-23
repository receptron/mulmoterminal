// Office mode's documents screen: the list, and opening one.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { i18n } from "../../../src/i18n";
import type { OfficeDocumentRow } from "../../../common/officeDocuments";

const open = vi.fn<(doc: OfficeDocumentRow, wanted?: () => boolean) => Promise<string>>();
const remove = vi.fn<(doc: OfficeDocumentRow) => Promise<boolean>>();
const versions = vi.fn(async () => [{ n: 1, at: Date.now(), by: "agent" as const }]);
const restore = vi.fn(async () => true);
const startNew = vi.fn<(wanted?: () => boolean) => Promise<undefined>>(async () => undefined);
const startRequest = vi.fn<(request: string, wanted?: () => boolean) => Promise<string>>();
let rows: OfficeDocumentRow[] = [];
let status = "ready";

vi.mock("../../../src/composables/officeDocuments", async () => {
  const { ref } = await import("vue");
  return {
    useOfficeDocuments: () => ({
      documents: ref(rows),
      status: ref(status),
      load: async () => undefined,
      open,
      remove,
      versions,
      restore,
      startNew,
      startRequest,
    }),
  };
});

const OfficeDocuments = (await import("../../../src/components/OfficeDocuments.vue")).default;

const PLAN: OfficeDocumentRow = {
  id: "d1",
  title: "Plan",
  kind: "document",
  updatedAt: Date.now(),
  versions: 1,
  note: "**Done:** Wrote the\nfirst draft.",
  notes: [],
  sessions: [],
};
const SALES: OfficeDocumentRow = { id: "d2", title: "Sales", kind: "spreadsheet", updatedAt: Date.now(), versions: 3, note: null, notes: [], sessions: [] };

const show = (confirm?: (message: string) => boolean) => mount(OfficeDocuments, { props: confirm ? { confirm } : {}, global: { plugins: [i18n] } });

beforeEach(() => {
  rows = [PLAN, SALES];
  status = "ready";
  open.mockReset().mockResolvedValue("opened");
  remove.mockReset().mockResolvedValue(true);
  startRequest.mockReset().mockResolvedValue("ready");
  localStorage.clear();
});

afterEach(() => vi.clearAllMocks());

describe("OfficeDocuments", () => {
  it("lists each document with its title, its kind and the note about its last conversation", () => {
    const w = show();
    const listed = w.findAll('[data-testid="office-document-row"]').map((row) => row.text());
    expect(listed).toHaveLength(2);
    expect(listed[0]).toContain("Plan");
    expect(listed[0]).toContain("Document");
    expect(listed[0]).toContain("Wrote the first draft.");
    expect(listed[1]).toContain("Spreadsheet");
  });

  it.each(["opened", "shown"])("opens the chosen document and closes itself: %s", async (outcome) => {
    open.mockResolvedValue(outcome);
    const w = show();
    await w.find('[data-testid="office-document-open"]').trigger("click");
    await flushPromises();
    expect(open.mock.calls[0]?.[0]).toEqual(PLAN);
    expect(w.emitted("close")).toHaveLength(1);
  });

  it.each(["full", "failed"])("stays open and says why when opening ends as %s", async (outcome) => {
    open.mockResolvedValue(outcome);
    const w = show();
    await w.find('[data-testid="office-document-open"]').trigger("click");
    await flushPromises();
    expect(w.emitted("close")).toBeUndefined();
    expect(w.find('[data-testid="office-documents-problem"]').text().length).toBeGreaterThan(0);
  });

  it("offers examples as one row beside a list with documents in it, and as cards beside an empty one", () => {
    expect(show().find('[data-testid="office-guide"]').attributes("data-size")).toBe("row");
    rows = [];
    expect(show().find('[data-testid="office-guide"]').attributes("data-size")).toBe("cards");
  });

  it("does not show the cards while the list is still being read", () => {
    rows = [];
    status = "loading";
    expect(show().find('[data-testid="office-guide"]').attributes("data-size")).toBe("row");
  });

  it("starts on the example chosen, then leaves for the chat", async () => {
    const w = show();
    await w.find('[data-testid="office-guide-start-minutes"]').trigger("click");
    await flushPromises();
    expect(startRequest.mock.calls[0]?.[0]).toContain("minutes");
    expect(w.emitted("close")).toHaveLength(1);
  });

  it("stays and says why when there is no room for the example's conversation", async () => {
    startRequest.mockResolvedValue("full");
    const w = show();
    await w.find('[data-testid="office-guide-start-minutes"]').trigger("click");
    await flushPromises();
    expect(w.emitted("close")).toBeUndefined();
    expect(w.find('[data-testid="office-documents-problem"]').text().length).toBeGreaterThan(0);
  });

  it("stays, with the examples, when the request could not be started on", async () => {
    startRequest.mockResolvedValue("dropped");
    const w = show();
    await w.find('[data-testid="office-guide-start-minutes"]').trigger("click");
    await flushPromises();
    expect(w.emitted("close")).toBeUndefined();
    expect(w.find('[data-testid="office-guide-start-minutes"]').attributes("disabled")).toBeUndefined();
  });

  it("starts a conversation for something new, then leaves for it", async () => {
    const w = show();
    await w.find('[data-testid="office-documents-new"]').trigger("click");
    await flushPromises();
    expect(startNew).toHaveBeenCalledTimes(1);
    expect(w.emitted("close")).toHaveLength(1);
  });

  it("stays, with the list, when the opening was dropped", async () => {
    open.mockResolvedValue("dropped");
    const w = show();
    await w.find('[data-testid="office-document-open"]').trigger("click");
    await flushPromises();
    expect(w.emitted("close")).toBeUndefined();
    expect(w.find('[data-testid="office-documents-problem"]').exists()).toBe(false);
    expect(w.find('[data-testid="office-document-open"]').attributes("disabled")).toBeUndefined();
  });

  it("no longer wants the document opened, and takes the user nowhere, once the documents are left", async () => {
    let opened: () => void = () => undefined;
    open.mockImplementationOnce(() => new Promise((resolve) => (opened = () => resolve("opened"))));
    const w = show();
    await w.find('[data-testid="office-document-open"]').trigger("click");
    const wanted = open.mock.calls[0]?.[1];
    expect(wanted?.()).toBe(true);
    w.unmount();
    expect(wanted?.()).toBe(false);
    // Coming back for another document does not make the first one wanted again.
    const back = show();
    await back.findAll('[data-testid="office-document-open"]')[1]?.trigger("click");
    expect(open.mock.calls[1]?.[0]).toEqual(SALES);
    expect(open.mock.calls[1]?.[1]?.()).toBe(true);
    expect(wanted?.()).toBe(false);
    opened();
    await flushPromises();
    expect(w.emitted("close")).toBeUndefined();
  });

  it("starts nothing, and takes the user nowhere, when the documents are left before the conversation is found", async () => {
    let wanted: (() => boolean) | undefined;
    let found: () => void = () => undefined;
    startNew.mockImplementationOnce((still?: () => boolean) => {
      wanted = still;
      return new Promise<undefined>((resolve) => (found = () => resolve(undefined)));
    });
    const w = show();
    await w.find('[data-testid="office-documents-new"]').trigger("click");
    w.unmount();
    found();
    await flushPromises();
    expect(wanted?.()).toBe(false);
    expect(w.emitted("close")).toBeUndefined();
  });

  it("says so when there is nothing yet, and when the list could not be read", () => {
    rows = [];
    expect(show().find('[data-testid="office-documents-none"]').exists()).toBe(true);
    status = "failed";
    expect(show().find('[data-testid="office-documents-failed"]').exists()).toBe(true);
  });

  describe("taking a document off the list", () => {
    it("asks first, naming the document and saying its file stays, then removes it and stays open", async () => {
      const asked: string[] = [];
      const w = show((message) => {
        asked.push(message);
        return true;
      });
      await w.findAll('[data-testid="office-document-remove"]')[1]?.trigger("click");
      await flushPromises();
      expect(asked).toHaveLength(1);
      expect(asked[0]).toContain("Sales");
      expect(asked[0]).toContain("workspace");
      expect(remove).toHaveBeenCalledWith(SALES);
      expect(open).not.toHaveBeenCalled();
      expect(w.emitted("close")).toBeUndefined();
      expect(w.find('[data-testid="office-documents-problem"]').exists()).toBe(false);
    });

    it("removes nothing when the user says no", async () => {
      const w = show(() => false);
      await w.find('[data-testid="office-document-remove"]').trigger("click");
      await flushPromises();
      expect(remove).not.toHaveBeenCalled();
    });

    it("says so when the removal fails", async () => {
      remove.mockResolvedValue(false);
      const w = show(() => true);
      await w.find('[data-testid="office-document-remove"]').trigger("click");
      await flushPromises();
      expect(w.find('[data-testid="office-documents-problem"]').text().length).toBeGreaterThan(0);
    });

    it("names the document it removes, for a screen reader", () => {
      expect(show().find('[data-testid="office-document-remove"]').attributes("aria-label")).toContain("Plan");
    });
  });

  describe("a document's versions", () => {
    it("opens under the row of the document asked for, and closes again", async () => {
      const w = show();
      const toggle = w.findAll('[data-testid="office-document-versions-toggle"]')[1];
      await toggle?.trigger("click");
      await flushPromises();
      expect(versions).toHaveBeenCalledWith(SALES);
      expect(toggle?.attributes("aria-expanded")).toBe("true");
      const rows = w.findAll('[data-testid="office-document-row"]');
      expect(rows[1]?.find('[data-testid="office-document-versions"]').exists()).toBe(true);
      expect(rows[0]?.find('[data-testid="office-document-versions"]').exists()).toBe(false);
      await toggle?.trigger("click");
      expect(w.find('[data-testid="office-document-versions"]').exists()).toBe(false);
    });
  });
});

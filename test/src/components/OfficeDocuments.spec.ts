// Office mode's documents screen: the list, and opening one.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { i18n } from "../../../src/i18n";
import type { OfficeDocumentRow } from "../../../common/officeDocuments";

const open = vi.fn<(doc: OfficeDocumentRow) => Promise<string>>();
let rows: OfficeDocumentRow[] = [];
let status = "ready";

vi.mock("../../../src/composables/officeDocuments", async () => {
  const { ref } = await import("vue");
  return { useOfficeDocuments: () => ({ documents: ref(rows), status: ref(status), load: async () => undefined, open }) };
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

const show = () => mount(OfficeDocuments, { global: { plugins: [i18n] } });

beforeEach(() => {
  rows = [PLAN, SALES];
  status = "ready";
  open.mockReset().mockResolvedValue("opened");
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

  it("opens the chosen document and closes itself", async () => {
    const w = show();
    await w.find('[data-testid="office-document-open"]').trigger("click");
    await flushPromises();
    expect(open).toHaveBeenCalledWith(PLAN);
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

  it("closes for something new", async () => {
    const w = show();
    await w.find('[data-testid="office-documents-new"]').trigger("click");
    expect(w.emitted("close")).toHaveLength(1);
  });

  it("says so when there is nothing yet, and when the list could not be read", () => {
    rows = [];
    expect(show().find('[data-testid="office-documents-none"]').exists()).toBe(true);
    status = "failed";
    expect(show().find('[data-testid="office-documents-failed"]').exists()).toBe(true);
  });
});

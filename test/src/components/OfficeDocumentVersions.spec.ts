// A document's versions under its row: the list, and putting one back.
import { describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { i18n } from "../../../src/i18n";
import type { OfficeVersionRow } from "../../../common/officeDocuments";

const OfficeDocumentVersions = (await import("../../../src/components/OfficeDocumentVersions.vue")).default;

const NOW = Date.now();
const KEPT: OfficeVersionRow[] = [
  { n: 3, at: NOW, by: "user" },
  { n: 2, at: NOW, by: "agent" },
  { n: 1, at: NOW, by: "agent" },
];

function show(list: () => Promise<OfficeVersionRow[] | null>, restore: (n: number) => Promise<boolean> = async () => true) {
  return mount(OfficeDocumentVersions, { props: { title: "Plan", list, restore }, global: { plugins: [i18n] } });
}

describe("OfficeDocumentVersions", () => {
  it("lists the versions, newest first, saying who made each and which is current", async () => {
    const w = show(async () => KEPT);
    await flushPromises();
    const rows = w.findAll('[data-testid="office-version-row"]').map((row) => row.text());
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain("v3");
    expect(rows[0]).toContain("you");
    expect(rows[1]).toContain("the agent");
    expect(w.findAll('[data-testid="office-version-current"]')).toHaveLength(1);
    expect(w.findAll('[data-testid="office-version-restore"]')).toHaveLength(2);
  });

  it("puts back the chosen version, says so, and reads the list again", async () => {
    const list = vi.fn(async () => KEPT);
    const restore = vi.fn(async () => true);
    const w = show(list, restore);
    await flushPromises();
    await w.findAll('[data-testid="office-version-restore"]')[1]?.trigger("click");
    await flushPromises();
    expect(restore).toHaveBeenCalledWith(1);
    expect(list).toHaveBeenCalledTimes(2);
    const said = w.get('[data-testid="office-version-outcome"]');
    expect(said.text()).toContain("Version 1");
    expect(said.attributes("role")).toBe("status");
  });

  it("says so when the version could not be put back", async () => {
    const w = show(
      async () => KEPT,
      async () => false,
    );
    await flushPromises();
    await w.find('[data-testid="office-version-restore"]').trigger("click");
    await flushPromises();
    expect(w.get('[data-testid="office-version-outcome"]').attributes("role")).toBe("alert");
  });

  it("says the list could not be read", async () => {
    const w = show(async () => null);
    await flushPromises();
    expect(w.find('[data-testid="office-versions-failed"]').exists()).toBe(true);
  });

  it("restores one version at a time", async () => {
    const pending: { resolve: (ok: boolean) => void }[] = [];
    const restore = vi.fn(() => new Promise<boolean>((resolve) => pending.push({ resolve })));
    const w = show(async () => KEPT, restore);
    await flushPromises();
    const buttons = w.findAll('[data-testid="office-version-restore"]');
    await buttons[0]?.trigger("click");
    await buttons[1]?.trigger("click");
    expect(restore).toHaveBeenCalledTimes(1);
    pending[0]?.resolve(true);
    await flushPromises();
  });
});

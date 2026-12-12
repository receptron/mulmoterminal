// The examples a place of the office offers: their three sizes, and what choosing one hands over.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { i18n } from "../../../src/i18n";
import OfficeGuide from "../../../src/components/OfficeGuide.vue";
import { OFFICE_GUIDE_HIDDEN_KEY, OFFICE_GUIDE_STARTERS, officeGuideHidden, reloadOfficeGuide } from "../../../src/components/officeGuide";
import { officeEn } from "../../../src/i18n/office/en";

const show = (place: "documents" | "collections", empty: boolean) => mount(OfficeGuide, { props: { place, empty }, global: { plugins: [i18n] } });

beforeEach(() => {
  localStorage.removeItem(OFFICE_GUIDE_HIDDEN_KEY);
  reloadOfficeGuide();
});
afterEach(() => localStorage.removeItem(OFFICE_GUIDE_HIDDEN_KEY));

describe("OfficeGuide", () => {
  it("shows cards, each with a line about it, in a place with nothing in it", () => {
    const w = show("documents", true);
    expect(w.find('[data-testid="office-guide"]').attributes("data-size")).toBe("cards");
    const minutes = w.find('[data-testid="office-guide-start-minutes"]').text();
    expect(minutes).toContain(officeEn.officeGuide.documents.minutes.title);
    expect(minutes).toContain(officeEn.officeGuide.documents.minutes.tip);
    expect(w.findAll("button")).toHaveLength(OFFICE_GUIDE_STARTERS.documents.length);
  });

  it("shows one row of names, with a way to put it away, in a place with things in it", () => {
    const w = show("documents", false);
    expect(w.find('[data-testid="office-guide"]').attributes("data-size")).toBe("row");
    expect(w.find('[data-testid="office-guide-start-minutes"]').text()).toBe(`groups${officeEn.officeGuide.documents.minutes.title}`);
    expect(w.find('[data-testid="office-guide-hide"]').exists()).toBe(true);
  });

  it("hands over the request of the example chosen", async () => {
    const w = show("collections", false);
    await w.find('[data-testid="office-guide-start-expenses"]').trigger("click");
    expect(w.emitted("start")).toEqual([[officeEn.officeGuide.collections.expenses.ask]]);
  });

  it("says what a collection is, on the cards of the collections only", () => {
    expect(show("collections", true).text()).toContain(officeEn.officeGuide.collections.lead);
    expect(show("documents", true).findAll("p")).toHaveLength(1);
  });

  it("is put away to one small button, in this browser, and brought back from it", async () => {
    const w = show("documents", false);
    await w.find('[data-testid="office-guide-hide"]').trigger("click");
    expect(w.find('[data-testid="office-guide"]').exists()).toBe(false);
    expect(JSON.parse(localStorage.getItem(OFFICE_GUIDE_HIDDEN_KEY) ?? "null")).toEqual(["documents"]);
    // Each place is put away by itself.
    expect(officeGuideHidden("collections")).toBe(false);
    await w.find('[data-testid="office-guide-show"]').trigger("click");
    expect(w.find('[data-testid="office-guide"]').attributes("data-size")).toBe("row");
    expect(JSON.parse(localStorage.getItem(OFFICE_GUIDE_HIDDEN_KEY) ?? "null")).toEqual([]);
  });

  it("stays put away after a reload", () => {
    localStorage.setItem(OFFICE_GUIDE_HIDDEN_KEY, JSON.stringify(["collections", "nowhere"]));
    reloadOfficeGuide();
    expect(show("collections", false).find('[data-testid="office-guide-show"]').exists()).toBe(true);
    expect(show("documents", false).find('[data-testid="office-guide"]').exists()).toBe(true);
  });

  it("shows the cards in an empty place even when the row was put away", () => {
    localStorage.setItem(OFFICE_GUIDE_HIDDEN_KEY, JSON.stringify(["documents"]));
    reloadOfficeGuide();
    expect(show("documents", true).find('[data-testid="office-guide"]').attributes("data-size")).toBe("cards");
  });

  it("has every example worded in every language", () => {
    for (const locale of i18n.global.availableLocales) {
      for (const place of ["documents", "collections"] as const) {
        for (const { id } of OFFICE_GUIDE_STARTERS[place]) {
          for (const part of ["title", "tip", "ask"])
            expect(i18n.global.te(`officeGuide.${place}.${id}.${part}`, locale), `${locale} ${place}.${id}.${part}`).toBe(true);
        }
      }
    }
  });
});

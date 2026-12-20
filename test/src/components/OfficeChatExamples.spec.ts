// The examples in an office chat nothing has been said in: shown only while the box is empty.
import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { i18n } from "../../../src/i18n";
import OfficeChatExamples from "../../../src/components/OfficeChatExamples.vue";
import { officeEn } from "../../../src/i18n/office/en";

const show = (empty: boolean, draft: string) => mount(OfficeChatExamples, { props: { empty, draft }, global: { plugins: [i18n] } });

describe("OfficeChatExamples", () => {
  it("shows the document examples as cards in an empty conversation with an empty box", () => {
    expect(show(true, "").find('[data-testid="office-guide"]').attributes("data-size")).toBe("cards");
  });

  it("shows nothing once something was said or sent, or while the box holds text", () => {
    expect(show(false, "").html()).not.toContain("office-guide");
    expect(show(true, "typed").html()).not.toContain("office-guide");
    expect(show(false, "typed").html()).not.toContain("office-guide");
  });

  it("hands over the chosen example's request", async () => {
    const w = show(true, "");
    await w.get('[data-testid="office-guide-start-minutes"]').trigger("click");
    expect(w.emitted("start")).toEqual([[officeEn.officeGuide.documents.minutes.ask]]);
  });
});

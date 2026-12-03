// #3809. Settings' feature list: the guide's page in the UI's guide language, re-read when the
// language changes, with only the latest answer shown.
import { describe, it, expect, vi, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { i18n } from "../../../../src/i18n";

const state = vi.hoisted(() => ({
  asked: [] as string[],
  fail: false,
  pending: new Map<string, () => void>(),
  hold: false,
}));
vi.mock("../../../../src/composables/featureList", () => ({
  fetchFeatureList: (locale: string) => {
    state.asked.push(locale);
    const page = state.fail ? null : { title: "List", asOf: "15.8.0", markdown: `- Body in ${locale}`, url: `https://example.com/${locale}` };
    if (!state.hold) return Promise.resolve(page);
    return new Promise((resolve) => state.pending.set(locale, () => resolve(page)));
  },
}));

const FeatureListSection = (await import("../../../../src/components/settings/FeatureListSection.vue")).default;

afterEach(() => {
  state.asked.length = 0;
  state.fail = false;
  state.pending.clear();
  state.hold = false;
  i18n.global.locale.value = "en";
});

type Locale = typeof i18n.global.locale.value;
const ENGLISH_NOTE: [Locale, boolean][] = [
  ["en", false],
  ["ja", false],
  ["ko", true],
  ["zh-CN", true],
  ["zh-TW", true],
];

const mountSection = () => mount(FeatureListSection, { global: { plugins: [i18n] } });

describe("FeatureListSection", () => {
  it("shows the list, the version it is current as of and the web link", async () => {
    const w = mountSection();
    await flushPromises();
    const page = w.find('[data-testid="feature-list-page"]');
    expect(page.find("li").text()).toBe("Body in en");
    expect(w.find('[data-testid="feature-list-as-of"]').text()).toContain("15.8.0");
    expect(page.find("a[target=_blank]").attributes("href")).toBe("https://example.com/en");
  });

  it.each(ENGLISH_NOTE)("in %s, says the page is English: %s", async (locale, english) => {
    i18n.global.locale.value = locale;
    const w = mountSection();
    await flushPromises();
    expect(w.find('[data-testid="feature-list-english"]').exists()).toBe(english);
  });

  it("says so when the list cannot be read", async () => {
    state.fail = true;
    const w = mountSection();
    await flushPromises();
    expect(w.find('[data-testid="feature-list-failed"]').exists()).toBe(true);
    expect(w.find('[data-testid="feature-list-page"]').exists()).toBe(false);
  });

  it("re-reads in the new language and shows only the latest answer", async () => {
    state.hold = true;
    const w = mountSection();
    await flushPromises();
    i18n.global.locale.value = "ja";
    await flushPromises();
    expect(state.asked).toEqual(["en", "ja"]);
    state.pending.get("ja")?.();
    await flushPromises();
    state.pending.get("en")?.();
    await flushPromises();
    expect(w.find('[data-testid="feature-list-page"] li').text()).toBe("Body in ja");
  });
});

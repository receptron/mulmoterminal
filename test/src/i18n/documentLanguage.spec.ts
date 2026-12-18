// `<html lang>` follows the language the page actually shows, whichever way it was changed.
import { describe, it, expect, afterEach } from "vitest";
import { nextTick } from "vue";

const { i18n } = await import("../../../src/i18n");
const { uiLanguage, UI_LOCALES } = await import("../../../src/composables/uiLanguage");

afterEach(() => {
  uiLanguage.value = "en";
  i18n.global.locale.value = "en";
});

describe("the page's lang attribute", () => {
  it("starts as the locale shown", () => {
    expect(document.documentElement.lang).toBe(i18n.global.locale.value);
  });

  it.each(UI_LOCALES.map(({ code }) => code))("follows the language picked: %s", async (code) => {
    uiLanguage.value = code;
    await nextTick();
    expect(document.documentElement.lang).toBe(code);
  });

  it("follows a locale set directly on the runtime", () => {
    i18n.global.locale.value = "zh-TW";
    expect(document.documentElement.lang).toBe("zh-TW");
  });
});

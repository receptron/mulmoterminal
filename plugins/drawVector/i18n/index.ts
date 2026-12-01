import type { UiLocale } from "../../../src/composables/uiLanguage.js";
import { drawVectorEn } from "./en.js";
import { drawVectorJa } from "./ja.js";
import { drawVectorKo } from "./ko.js";
import { drawVectorZhCN } from "./zh-CN.js";
import { drawVectorZhTW } from "./zh-TW.js";

type Translated<T> = T extends string ? string : { [K in keyof T]: Translated<T[K]> };

// The card's own words, kept with the plugin. Keyed by every UI locale, so a locale added to the app is a type error here until it is translated.
export const DRAW_MESSAGES: Record<UiLocale, { drawVector: Translated<typeof drawVectorEn> }> = {
  en: { drawVector: drawVectorEn },
  ja: { drawVector: drawVectorJa },
  ko: { drawVector: drawVectorKo },
  "zh-CN": { drawVector: drawVectorZhCN },
  "zh-TW": { drawVector: drawVectorZhTW },
};

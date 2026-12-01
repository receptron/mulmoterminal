import type { UiLocale } from "../../../src/composables/uiLanguage.js";
import { animateVectorEn } from "./en.js";
import { animateVectorJa } from "./ja.js";
import { animateVectorKo } from "./ko.js";
import { animateVectorZhCN } from "./zh-CN.js";
import { animateVectorZhTW } from "./zh-TW.js";

type Translated<T> = T extends string ? string : { [K in keyof T]: Translated<T[K]> };

// The card's own words, kept with the plugin. Keyed by every UI locale, so a locale added to the app is a type error here until it is translated.
export const ANIMATE_MESSAGES: Record<UiLocale, { animateVector: Translated<typeof animateVectorEn> }> = {
  en: { animateVector: animateVectorEn },
  ja: { animateVector: animateVectorJa },
  ko: { animateVector: animateVectorKo },
  "zh-CN": { animateVector: animateVectorZhCN },
  "zh-TW": { animateVector: animateVectorZhTW },
};

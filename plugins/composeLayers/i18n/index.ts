import type { UiLocale } from "../../../src/composables/uiLanguage.js";
import { composeLayersEn } from "./en.js";
import { composeLayersJa } from "./ja.js";
import { composeLayersKo } from "./ko.js";
import { composeLayersZhCN } from "./zh-CN.js";
import { composeLayersZhTW } from "./zh-TW.js";

type Translated<T> = T extends string ? string : { [K in keyof T]: Translated<T[K]> };

// The card's own words, kept with the plugin. Keyed by every UI locale, so a locale added to the app is a type error here until it is translated.
export const COMPOSE_MESSAGES: Record<UiLocale, { composeLayers: Translated<typeof composeLayersEn> }> = {
  en: { composeLayers: composeLayersEn },
  ja: { composeLayers: composeLayersJa },
  ko: { composeLayers: composeLayersKo },
  "zh-CN": { composeLayers: composeLayersZhCN },
  "zh-TW": { composeLayers: composeLayersZhTW },
};

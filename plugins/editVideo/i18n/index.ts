import type { UiLocale } from "../../../src/composables/uiLanguage.js";
import { editVideoEn } from "./en.js";
import { editVideoJa } from "./ja.js";
import { editVideoKo } from "./ko.js";
import { editVideoZhCN } from "./zh-CN.js";
import { editVideoZhTW } from "./zh-TW.js";

type Translated<T> = T extends string ? string : { [K in keyof T]: Translated<T[K]> };

// The card's own words, kept with the plugin. Keyed by every UI locale, so a locale added to the app is a type error here until it is translated.
export const EDIT_VIDEO_MESSAGES: Record<UiLocale, { editVideo: Translated<typeof editVideoEn> }> = {
  en: { editVideo: editVideoEn },
  ja: { editVideo: editVideoJa },
  ko: { editVideo: editVideoKo },
  "zh-CN": { editVideo: editVideoZhCN },
  "zh-TW": { editVideo: editVideoZhTW },
};

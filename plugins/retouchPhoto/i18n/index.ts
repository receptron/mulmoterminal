import type { UiLocale } from "../../../src/composables/uiLanguage.js";
import { retouchPhotoEn } from "./en.js";
import { retouchPhotoJa } from "./ja.js";
import { retouchPhotoKo } from "./ko.js";
import { retouchPhotoZhCN } from "./zh-CN.js";
import { retouchPhotoZhTW } from "./zh-TW.js";

type Translated<T> = T extends string ? string : { [K in keyof T]: Translated<T[K]> };

// The card's own words, kept with the plugin so it carries them if it moves to a package. Keyed by
// every UI locale, so a locale added to the app is a type error here until it is translated.
export const RETOUCH_MESSAGES: Record<UiLocale, { retouchPhoto: Translated<typeof retouchPhotoEn> }> = {
  en: { retouchPhoto: retouchPhotoEn },
  ja: { retouchPhoto: retouchPhotoJa },
  ko: { retouchPhoto: retouchPhotoKo },
  "zh-CN": { retouchPhoto: retouchPhotoZhCN },
  "zh-TW": { retouchPhoto: retouchPhotoZhTW },
};

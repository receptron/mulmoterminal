# fix: the page's lang attribute follows the UI language (#4131)

## Problem

`index.html` declares `<html lang="en">` and nothing changes it, so with the UI in Japanese,
Korean or Chinese the page still says English. Screen readers pick pronunciation from it, the
browser picks CJK glyph variants from it, and translation and spell checking trust it.

## Change

`src/i18n/index.ts` watches `i18n.global.locale` (immediate, synchronous) and writes it to
`document.documentElement.lang`. The locale codes (`en`, `ja`, `zh-CN`, `zh-TW`, `ko`) are BCP 47
tags already, so they go in unchanged.

Watching the runtime locale rather than the `uiLanguage` setting means any writer of the locale is
followed, and "auto" is reflected as the language it resolved to.

## Not changed

`index.html` keeps `lang="en"`: it is what the page says before the script runs, and English is
the fallback bundle.

## Test

`test/src/i18n/documentLanguage.spec.ts`: the initial value, every bundle picked through
`uiLanguage`, and a locale set directly on the runtime.

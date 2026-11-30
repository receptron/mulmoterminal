// The forms of `import.meta.url` / `import.meta.dirname` whose meaning does not depend on how deep
// the file sits, so they survive compiling to a different directory. Anything else is reported.
const PERMITTED_FORMS = [
  /createRequire\(import\.meta\.url\)/g,
  // A sibling of this file: compiled output keeps siblings together.
  /new URL\((["'])\.\/[^"'/]+\1, import\.meta\.url\)/g,
];

const META_USE = /import\.meta\.(url|dirname|filename)/;

/** Lines in `source` that use import.meta in any form not in PERMITTED_FORMS, as `<line>: <text>`. */
export const climbingMetaUses = (source: string): string[] =>
  source.split("\n").flatMap((line, index) => {
    const remainder = PERMITTED_FORMS.reduce((text, form) => text.replace(form, ""), line);
    return META_USE.test(remainder) ? [`${index + 1}: ${line.trim()}`] : [];
  });

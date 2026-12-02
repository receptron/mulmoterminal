/** A stylesheet with its comments stripped, so a selector named inside one is never read as a rule. */
export function stripCssComments(css: string): string {
  const parts: string[] = [];
  let at = 0;
  for (let open = css.indexOf("/*"); open !== -1; open = css.indexOf("/*", at)) {
    parts.push(css.slice(at, open));
    const close = css.indexOf("*/", open + 2);
    if (close === -1) return parts.join("");
    at = close + 2;
  }
  parts.push(css.slice(at));
  return parts.join("");
}

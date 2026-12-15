// The URLs a terminal links, as xterm's WebLinksAddon finds and accepts them (its `strictUrlRegex`
// and `isUrl`, which it does not export), so a URL joined across rows here has the last character
// the addon's would — no closing bracket, quote or sentence punctuation — and one the addon would
// refuse is refused here too.
export const TERMINAL_URL = /(https?|HTTPS?):\/{2}[^\s"'!*(){}|\\^<>`]*[^\s"':,.!?{}|\\^~[\]`()<>]/;
// The characters a URL's body may hold: what a row can end on, or start with, inside one.
export const URL_BODY_CHARS = "[^\\s\"'!*(){}|\\\\^<>`]+";

function credentialsOf(url: URL): string {
  if (!url.username) return "";
  return url.password ? `${url.username}:${url.password}@` : `${url.username}@`;
}

/** Whether `text` parses as a URL naming a user before its host (`user@host`, `user:pass@host`). */
export function carriesUserInfo(text: string): boolean {
  try {
    return new URL(text).username !== "";
  } catch {
    return false;
  }
}

/** Whether `text` parses as a URL whose host is the one it shows, as the addon checks a match. */
export function isAddonUrl(text: string): boolean {
  try {
    const url = new URL(text);
    return text.toLocaleLowerCase().startsWith(`${url.protocol}//${credentialsOf(url)}${url.host}`.toLocaleLowerCase());
  } catch {
    return false;
  }
}

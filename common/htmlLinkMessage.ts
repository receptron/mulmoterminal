// The wire between a page shown by presentHtml and the card that shows it (#4415). In `common/` for
// the reason mdPreviewMessage.ts is: the server writes the script that posts, and the card reads it.
import { EXTERNAL_HREF, externalHref } from "./mdPreviewMessage.js";
import { isRecord } from "./isRecord.js";

/** Tags what the page sent. A page's own scripts can send it too, so it proves nothing. */
export const HTML_LINK_FROM_FRAME = "mulmoterminal-html-link";
/** Tags the card's answer to `hello`: it opens links, so the page may hand them over. */
export const HTML_LINK_FROM_HOST = "mulmoterminal-html-link-host";

/** `hello` asks whether the card opens links; `open` is a clicked link. */
export type HtmlLinkMessage = { kind: "hello" } | { kind: "open"; href: string };

/** What the page said, or null for any other message and for a link that is not http(s). */
export const htmlLinkMessage = (data: unknown): HtmlLinkMessage | null => {
  if (!isRecord(data) || data.source !== HTML_LINK_FROM_FRAME) return null;
  if (data.kind === "hello") return { kind: "hello" };
  const href = data.kind === "open" ? externalHref(data.href) : null;
  return href === null ? null : { kind: "open", href };
};

/** Hands a clicked external link to the card.
 *
 *  Only once the card has answered `hello`: a card from an older version (a tab left open, another
 *  machine showing this one's page) opens nothing, and the link must stay the browser's there.
 *
 *  The deciding listener is moved to the end of the window's list on every click, so it runs after
 *  the page's own handlers whenever they were added, and a link the page handles stays the page's.
 *
 *  It shares the page's globals and its body. The element removes itself, or `:last-child` would match
 *  it; and names are read off `window`, since a page's `const parent` hides the bare one. A page's
 *  `var parent` replaces `window.parent` too, and `top` is the one that cannot be replaced. */
export const HTML_LINK_REPORTER_TAG = `<script>(() => {
  document.currentScript?.remove();
  const host = [window.parent, window.top].find((candidate) => typeof candidate?.postMessage === "function");
  if (host === window) return;
  const post = (message) => host.postMessage({ ...message, source: ${JSON.stringify(HTML_LINK_FROM_FRAME)} }, "*");
  let answered = false;
  const decide = (event) => {
    if (!answered || event.defaultPrevented) return;
    const link = event.composedPath().find((node) => typeof node.matches === "function" && node.matches("a, area"));
    const written = link ? link.getAttribute("href") ?? link.getAttributeNS("http://www.w3.org/1999/xlink", "href") : null;
    const href = (written ?? "").trim();
    if (!${EXTERNAL_HREF}.test(href)) return;
    event.preventDefault();
    post({ kind: "open", href });
  };
  window.addEventListener("message", (event) => {
    if (event.source === host && event.data?.source === ${JSON.stringify(HTML_LINK_FROM_HOST)}) answered = true;
  });
  window.addEventListener("click", () => {
    window.removeEventListener("click", decide);
    window.addEventListener("click", decide);
  }, true);
  post({ kind: "hello" });
})();</script>`;

// The wire between a page shown by presentHtml and the card that shows it (#4415). In `common/` for
// the reason mdPreviewMessage.ts is: the server writes the script that posts, and the card reads it.
import { EXTERNAL_HREF, externalHref } from "./mdPreviewMessage.js";
import { isRecord } from "./isRecord.js";

/** Tags a clicked external link. A page's own scripts can post it too, so it proves nothing. */
export const HTML_LINK_FROM_FRAME = "mulmoterminal-html-link";

/** The http(s) URL a message asks the host to open, or null for any other message. */
export const htmlLinkHref = (data: unknown): string | null => (isRecord(data) && data.source === HTML_LINK_FROM_FRAME ? externalHref(data.href) : null);

/** Hands a clicked external link to the card. On `window` and after the page's own handlers, so a
 *  link the page handles itself stays the page's. In a tab of its own the page has no host to ask,
 *  and its links are left alone. */
export const HTML_LINK_REPORTER_TAG = `<script>(() => {
  if (parent === window) return;
  const host = parent;
  addEventListener("click", (event) => {
    if (event.defaultPrevented) return;
    const link = event.composedPath().find((node) => node instanceof Element && node.matches("a[href]"));
    const href = link ? link.getAttribute("href").trim() : "";
    if (!${EXTERNAL_HREF}.test(href)) return;
    event.preventDefault();
    host.postMessage({ source: ${JSON.stringify(HTML_LINK_FROM_FRAME)}, href }, "*");
  });
})();</script>`;

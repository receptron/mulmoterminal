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
 *  Whether the page handled the click, and where the link goes, are known only when its handlers are
 *  done, and by then the browser is following the link. So the link becomes a `_blank` one as the click
 *  leaves the page's handlers — this frame has no `allow-popups`, so following that does nothing — and
 *  is handed over afterwards unless the page cancelled it. Not sooner: a handler may read `target`. The
 *  click leaves at the window, or at the element where it was stopped, so each one on its way is asked
 *  last; `stopImmediatePropagation` skips that question, so it is followed by one of its own — in a
 *  microtask, which for a user's click runs between the handler and the browser, and at once for a
 *  click a script made, where it would not. A
 *  click with a modifier key is left alone: the browser opens that one itself, sandbox or not, and
 *  handing it over too would open it twice.
 *
 *  The script shares the page's globals and its body. The element removes itself, or `:last-child`
 *  would match it; and names are read off `window`, since a page's `const parent` hides the bare one. A
 *  page's `var parent` replaces `window.parent` too, and `top` is the one that cannot be replaced. */
export const HTML_LINK_REPORTER_TAG = `<script>(() => {
  document.currentScript?.remove();
  const host = [window.parent, window.top].find((candidate) => typeof candidate?.postMessage === "function");
  if (host === window) return;
  const setTimeout = window.setTimeout.bind(window);
  const queueMicrotask = window.queueMicrotask.bind(window);
  const post = (message) => host.postMessage({ ...message, source: ${JSON.stringify(HTML_LINK_FROM_FRAME)} }, "*");
  const hrefOf = (link) => (link.getAttribute("href") ?? link.getAttributeNS("http://www.w3.org/1999/xlink", "href") ?? "").trim();
  const isExternal = (link) => ${EXTERNAL_HREF}.test(hrefOf(link));
  let answered = false;
  window.addEventListener("message", (event) => {
    if (event.source === host && event.data?.source === ${JSON.stringify(HTML_LINK_FROM_HOST)}) answered = true;
  });
  window.addEventListener("click", (event) => {
    if (!answered || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const path = event.composedPath();
    const link = path.find((node) => typeof node.matches === "function" && node.matches("a, area"));
    if (!link) return;
    let written;
    const disarm = () => {
      if (written !== undefined || event.defaultPrevented || !isExternal(link)) return;
      written = link.getAttribute("target");
      link.setAttribute("target", "_blank");
    };
    const asItLeaves = (current) => {
      const ends = event.currentTarget === window && event.eventPhase !== event.CAPTURING_PHASE;
      if (current === event && (event.cancelBubble || ends)) disarm();
    };
    const phases = [true, false];
    path.forEach((node) => phases.forEach((capture) => node.addEventListener("click", asItLeaves, capture)));
    const stopAtOnce = event.stopImmediatePropagation;
    event.stopImmediatePropagation = () => {
      stopAtOnce.call(event);
      if (event.isTrusted) queueMicrotask(disarm);
      else disarm();
    };
    setTimeout(() => {
      path.forEach((node) => phases.forEach((capture) => node.removeEventListener("click", asItLeaves, capture)));
      if (written !== undefined && link.getAttribute("target") === "_blank") {
        if (written === null) link.removeAttribute("target");
        else link.setAttribute("target", written);
      }
      if (!event.defaultPrevented && isExternal(link)) post({ kind: "open", href: hrefOf(link) });
    });
  }, true);
  post({ kind: "hello" });
})();</script>`;

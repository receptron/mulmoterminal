// Opens the external links of an HTML page shown in a frame (#4415). The frame has no `allow-popups`,
// so the page posts a clicked link and the host opens it.
import { HTML_LINK_FROM_HOST, htmlLinkMessage } from "../../common/htmlLinkMessage";
import { listenToPreviewFrame } from "./sharedAppPreviewChannel";

// The page's own scripts can post a link too, so without a recent gesture nothing opens. The gesture
// may be one anywhere in the app: the browser does not say what it was on. The popup blocker asks for
// one too, but a user may have turned it off for this site. A browser that cannot tell is not
// answered, and the page keeps its links.
const canTellGesture = (): boolean => "userActivation" in navigator;

const answerPage = (data: unknown, page: Window | null): void => {
  const message = htmlLinkMessage(data);
  if (message === null || !canTellGesture()) return;
  // `"*"` because the page's origin is opaque and cannot be named.
  if (message.kind === "hello") page?.postMessage({ source: HTML_LINK_FROM_HOST }, "*");
  else if (navigator.userActivation.isActive) window.open(message.href, "_blank", "noopener,noreferrer");
};

/** `frame` is asked on every message, and answers null while it shows something other than an HTML
 *  page. Returns the function that stops listening. */
export const openLinksFromPage = (frame: () => HTMLIFrameElement | null): (() => void) =>
  listenToPreviewFrame(frame, (data) => answerPage(data, frame()?.contentWindow ?? null));

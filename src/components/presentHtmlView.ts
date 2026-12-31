// presentHtml's card with its external links working (#4415). The page's frame has no `allow-popups`,
// so the page posts a clicked link and this opens it.
import { defineComponent, h, markRaw, onBeforeUnmount, onMounted, shallowRef, type Component, type ComponentPublicInstance } from "vue";
import { HTML_LINK_FROM_HOST, htmlLinkMessage } from "../../common/htmlLinkMessage";
import { listenToPreviewFrame } from "../utils/sharedAppPreviewChannel";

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

export function withHtmlLinks(view: Component): Component {
  return markRaw(
    defineComponent({
      name: "PresentHtmlLinks",
      inheritAttrs: false,
      setup(_props, { attrs, slots }) {
        const card = shallowRef<ComponentPublicInstance | null>(null);
        const frame = (): HTMLIFrameElement | null => {
          const root: unknown = card.value?.$el;
          return root instanceof Element ? root.querySelector("iframe") : null;
        };
        let stopListening = (): void => {};
        onMounted(() => {
          stopListening = listenToPreviewFrame(frame, (data) => answerPage(data, frame()?.contentWindow ?? null));
        });
        onBeforeUnmount(() => stopListening());
        return () => h(view, { ...attrs, ref: card }, slots);
      },
    }),
  );
}

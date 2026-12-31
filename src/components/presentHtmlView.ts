// presentHtml's card with its external links working (#4415). The page's frame has no `allow-popups`,
// so the page posts a clicked link and this opens it.
import { defineComponent, h, markRaw, onBeforeUnmount, onMounted, shallowRef, type Component, type ComponentPublicInstance } from "vue";
import { htmlLinkHref } from "../../common/htmlLinkMessage";
import { listenToPreviewFrame } from "../utils/sharedAppPreviewChannel";

const openClickedLink = (data: unknown): void => {
  const href = htmlLinkHref(data);
  // The page's own scripts can post this message, so without a user's gesture nothing opens — the
  // popup blocker says the same, but a user may have turned it off for this site.
  if (href === null || !navigator.userActivation.isActive) return;
  window.open(href, "_blank", "noopener,noreferrer");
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
          stopListening = listenToPreviewFrame(frame, openClickedLink);
        });
        onBeforeUnmount(() => stopListening());
        return () => h(view, { ...attrs, ref: card }, slots);
      },
    }),
  );
}

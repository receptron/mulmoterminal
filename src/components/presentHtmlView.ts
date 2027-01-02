// presentHtml's card with its external links working (#4415).
import { defineComponent, h, markRaw, onBeforeUnmount, onMounted, shallowRef, type Component, type ComponentPublicInstance } from "vue";
import { openLinksFromPage } from "../utils/htmlPageLinks";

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
          stopListening = openLinksFromPage(frame);
        });
        onBeforeUnmount(() => stopListening());
        return () => h(view, { ...attrs, ref: card }, slots);
      },
    }),
  );
}

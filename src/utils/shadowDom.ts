// A plugin's view lives in a shadow root (PluginFrame.vue). Seen from the document, everything in it is its host element:
// `event.target`, `document.activeElement`, `closest` and `contains` all stop there.

const hostOf = (element: Element): Element | null => {
  const root = element.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
};

export const closestThroughShadow = (element: Element, selector: string): Element | null => {
  const found = element.closest(selector);
  if (found) return found;
  const host = hostOf(element);
  return host && closestThroughShadow(host, selector);
};

export const containsThroughShadow = (outer: Element, element: Element): boolean => {
  if (outer.contains(element)) return true;
  const host = hostOf(element);
  return host !== null && containsThroughShadow(outer, host);
};

/** The focused element itself where `element` is the host it is seen as. */
export const innermostFocused = (element: Element): Element => {
  const inner = element.shadowRoot?.activeElement;
  return inner ? innermostFocused(inner) : element;
};

// Fields inside a plugin's shadow root, which the document names only by the host of that root.

/** What has the focus inside `element`, or `element` itself. */
export const innermost = (element: Element): Element => {
  const inner = element.shadowRoot?.activeElement;
  return inner ? innermost(inner) : element;
};

export const activeField = (): Element | null => document.activeElement && innermost(document.activeElement);

/** Where an event began. Asked while it is heard: its path is empty afterwards. */
export const originOf = (event: Event): EventTarget | null => event.composedPath()[0] ?? event.target;

/** `closest`, going on from a shadow root to its host. */
export function closestAcrossRoots(element: Element, selector: string): Element | null {
  const found = element.closest(selector);
  if (found) return found;
  const root = element.getRootNode();
  return root instanceof ShadowRoot ? closestAcrossRoots(root.host, selector) : null;
}

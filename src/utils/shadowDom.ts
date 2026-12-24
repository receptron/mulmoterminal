/** The focused element itself. The document names only the host of a plugin's shadow root. */
export const innermostFocused = (element: Element): Element => {
  const inner = element.shadowRoot?.activeElement;
  return inner ? innermostFocused(inner) : element;
};

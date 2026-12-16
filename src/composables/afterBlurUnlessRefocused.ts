import { nextTick } from "vue";

// A tile the grid MOVES in the DOM blurs whatever is focused inside it, and the sort-reorder rule gives
// that focus back once the patch settles (#4097). So a blur is acted on only after the patch, and not at
// all when focus came back to the same element: that blur was the move, not the user leaving. A window
// losing focus keeps the element active, and that blur still counts as leaving.
export function afterBlurUnlessRefocused(el: HTMLElement | null, onLeft: () => void): void {
  void nextTick(() => {
    if (el === null || document.activeElement !== el || !document.hasFocus()) onLeft();
  });
}

// Presses on a list whose rows come and go by themselves.
import { onBeforeUnmount, watch, type Ref } from "vue";

/** How long the list has to have been still. */
export const SETTLE_MS = 500;

export interface SettledClicks {
  onPointerdown: (event: PointerEvent) => void;
  onPointerup: (event: PointerEvent) => void;
  onClick: (event: MouseEvent) => void;
}

/** Handlers for the area's captured events. A pointer's press counts only once nothing in the area has changed for a while,
 *  neither an element, nor a text, nor its size: before that it was aimed at what stood there before. This also turns away
 *  presses on what did not move. `above` tells of what can push the whole area. The keyboard presses what has the focus,
 *  wherever that is, so its presses always count. */
export function useSettledClicks(area: Readonly<Ref<HTMLElement | null>>, above: () => unknown): SettledClicks {
  let changedAtMs = -SETTLE_MS;
  const presses = new Map<number, { atMs: number; pointerType: string }>();
  let releasedPressAtMs: number | undefined;
  const noteChange = (): void => {
    changedAtMs = performance.now();
  };
  const content = new MutationObserver(noteChange);
  const size = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(noteChange);
  const stopWatching = (): void => {
    content.disconnect();
    size?.disconnect();
  };
  watch(above, noteChange, { flush: "post" });
  watch(area, (element) => {
    stopWatching();
    if (!element) return;
    noteChange();
    content.observe(element, { childList: true, characterData: true, subtree: true });
    size?.observe(element);
    // Scrolled to its end, what holds the area moves it when anything else in there shrinks.
    if (element.parentElement) size?.observe(element.parentElement);
  });
  onBeforeUnmount(stopWatching);

  // A click comes when the button is let go, and a busy page hears of it later still. One with no press of its own, as some
  // assistive tools send, goes by its own time. Some browsers do not say which pointer clicked: it is then the
  // one let go last, which its click follows at once.
  const takePress = (click: MouseEvent): number => {
    if ("pointerId" in click) {
      const press = presses.get(Number(click.pointerId));
      presses.delete(Number(click.pointerId));
      return press?.atMs ?? click.timeStamp;
    }
    const atMs = releasedPressAtMs;
    releasedPressAtMs = undefined;
    return atMs ?? click.timeStamp;
  };
  return {
    onPointerdown: (event) => {
      // The first of its type goes down only while no other of that type is: what is left of them led to no click.
      if (event.isPrimary) {
        presses.forEach(({ pointerType }, id) => {
          if (pointerType === event.pointerType) presses.delete(id);
        });
      }
      presses.set(event.pointerId, { atMs: event.timeStamp, pointerType: event.pointerType });
    },
    onPointerup: (event) => {
      releasedPressAtMs = presses.get(event.pointerId)?.atMs;
    },
    onClick: (event) => {
      if (event.detail === 0 || takePress(event) - changedAtMs >= SETTLE_MS) return;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}

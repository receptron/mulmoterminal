// The pointer side of an editor's handles: where a pointer is on the surface, and one drag at a time.
import { onBeforeUnmount, type Ref } from "vue";

export interface SurfacePoint {
  x: number;
  y: number;
}

/** The element's box on screen, or null when there is none to measure a pointer against (missing, or no area). */
export function measurableBox(element: Element | null | undefined): DOMRect | null {
  const box = element?.getBoundingClientRect();
  return box && box.width !== 0 && box.height !== 0 ? box : null;
}

/** Where the pointer is on a surface of `width` x `height` of its own units shown at `box`, and how many units a screen pixel is. */
function pointOnSurface(
  box: DOMRect,
  event: Pick<PointerEvent, "clientX" | "clientY">,
  width: number,
  height: number,
): { point: SurfacePoint; unitsPerPixel: number } {
  return {
    point: { x: ((event.clientX - box.left) / box.width) * width, y: ((event.clientY - box.top) / box.height) * height },
    unitsPerPixel: width / box.width,
  };
}

/** Where the pointer is on `element`, as `pointOnSurface` says; null when the element cannot be measured. */
export function pointerOn(
  element: Element | null | undefined,
  event: Pick<PointerEvent, "clientX" | "clientY">,
  width: number,
  height: number,
): { point: SurfacePoint; unitsPerPixel: number } | null {
  const box = measurableBox(element);
  return box ? pointOnSurface(box, event, width, height) : null;
}

/** One drag at a time, owned by the pointer that started it. The drag lives in the caller's own `ref`, so what it holds
 *  is reactive just as a ref makes it; `commit` keeps what was dragged, at the end, on a cancel and on unmount. */
export function usePointerDrag<T extends { pointerId: number }>(drag: Ref<T | null>, commit: () => void) {
  const owns = (event: PointerEvent): boolean => drag.value !== null && drag.value.pointerId === event.pointerId;

  /** Takes the pointer for `next`, unless the press is not on an element or a drag is already going. */
  function begin(event: PointerEvent, next: T): void {
    if (!(event.currentTarget instanceof Element) || drag.value) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.value = next;
  }

  function end(event: PointerEvent): void {
    if (!owns(event)) return;
    drag.value = null;
    commit();
  }

  /** The browser took the gesture away: `restore` puts back where the drag started, and that is kept. */
  function cancel(event: PointerEvent, restore: (started: T) => void): void {
    if (!drag.value || !owns(event)) return;
    const started = drag.value;
    drag.value = null;
    restore(started);
    commit();
  }

  // The card can remove the handles mid-drag; what was dragged so far is kept.
  onBeforeUnmount(() => {
    if (!drag.value) return;
    drag.value = null;
    commit();
  });

  return { owns, begin, end, cancel };
}

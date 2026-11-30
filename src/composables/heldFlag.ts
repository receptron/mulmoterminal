import { onBeforeUnmount, ref, watch, type Ref, type WatchSource } from "vue";

/** True once `source` has stayed true for `holdMs`; false the moment it is false.
 *
 *  For a signal that can be overtaken by a slower, more specific one: the wheel says "scrolled up"
 *  at once, and the server's copy-mode answer that should override it lands a probe later (#3649). */
export function useHeldFlag(source: WatchSource<boolean>, holdMs: number): Ref<boolean> {
  const held = ref(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  watch(
    source,
    (on) => {
      cancel();
      if (!on) held.value = false;
      else if (!held.value) timer = setTimeout(() => (held.value = true), holdMs);
    },
    { immediate: true },
  );
  onBeforeUnmount(cancel);
  return held;
}

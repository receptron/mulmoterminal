// A flag that turns on only once its source has stayed on for a while, and off at once (#3649).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { defineComponent, nextTick, ref, type Ref } from "vue";
import { mount } from "@vue/test-utils";
import { useHeldFlag } from "../../../src/composables/heldFlag";

const HOLD_MS = 400;

function held(initial: boolean) {
  const source = ref(initial);
  const owner: { flag: Ref<boolean> | null } = { flag: null };
  const wrapper = mount(
    defineComponent({
      setup() {
        owner.flag = useHeldFlag(source, HOLD_MS);
        return () => null;
      },
    }),
  );
  return { source, flag: () => owner.flag?.value, wrapper };
}

describe("useHeldFlag", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("turns on only after the source has held for the whole time", async () => {
    const { source, flag } = held(false);
    source.value = true;
    await nextTick();
    await vi.advanceTimersByTimeAsync(HOLD_MS - 1);
    expect(flag()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(flag()).toBe(true);
  });

  it("starts holding at once for a source that is already on", async () => {
    const { flag } = held(true);
    await vi.advanceTimersByTimeAsync(HOLD_MS);
    expect(flag()).toBe(true);
  });

  it("turns off the moment the source does", async () => {
    const { source, flag } = held(true);
    await vi.advanceTimersByTimeAsync(HOLD_MS);
    source.value = false;
    await nextTick();
    expect(flag()).toBe(false);
  });

  it("restarts the wait when the source dips before it held", async () => {
    const { source, flag } = held(true);
    await vi.advanceTimersByTimeAsync(HOLD_MS - 1);
    source.value = false;
    await nextTick();
    source.value = true;
    await nextTick();
    await vi.advanceTimersByTimeAsync(HOLD_MS - 1);
    expect(flag()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(flag()).toBe(true);
  });

  it("does not turn on after the owner is gone", async () => {
    const { flag, wrapper } = held(true);
    wrapper.unmount();
    await vi.advanceTimersByTimeAsync(HOLD_MS);
    expect(flag()).toBe(false);
  });
});

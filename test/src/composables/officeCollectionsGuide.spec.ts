// The examples over the office's list of collections: when they show, and starting on one.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { effectScope, ref, type EffectScope } from "vue";

const push = vi.fn();
vi.mock("../../../src/router", () => ({ router: { push } }));
const startOfficeRequest = vi.fn<(request: string, wanted: () => boolean) => Promise<string>>();
vi.mock("../../../src/composables/officeDocuments", () => ({ startOfficeRequest }));
const readOfficeCollections = vi.fn<() => Promise<{ slug: string }[] | null>>();
vi.mock("../../../src/composables/officeCollections", () => ({ readOfficeCollections }));

const { officeMode, OFFICE_ROUTE } = await import("../../../src/composables/officeMode");
const guideModule = await import("../../../src/composables/officeCollectionsGuide");

// Each guide watches the mode: one left running would read the list in a later test.
let scope: EffectScope;
const useOfficeCollectionsGuide = (onList: () => boolean) =>
  scope.run(() => guideModule.useOfficeCollectionsGuide(onList)) as ReturnType<typeof guideModule.useOfficeCollectionsGuide>;

beforeEach(() => {
  scope = effectScope();
  officeMode.value = true;
  push.mockReset();
  startOfficeRequest.mockReset().mockResolvedValue("ready");
  readOfficeCollections.mockReset().mockResolvedValue([{ slug: "clients" }]);
});
afterEach(() => {
  scope.stop();
  officeMode.value = false;
});

describe("useOfficeCollectionsGuide", () => {
  it("shows over the list of collections in the office only", () => {
    const onList = ref(true);
    const guide = useOfficeCollectionsGuide(() => onList.value);
    expect(guide.shown.value).toBe(true);
    onList.value = false;
    expect(guide.shown.value).toBe(false);
    onList.value = true;
    officeMode.value = false;
    expect(guide.shown.value).toBe(false);
  });

  it("does not read the collections outside the office", async () => {
    officeMode.value = false;
    useOfficeCollectionsGuide(() => true);
    await flushPromises();
    expect(readOfficeCollections).not.toHaveBeenCalled();
  });

  it("is empty only once the workspace is known to have no collection", async () => {
    readOfficeCollections.mockResolvedValue([]);
    const guide = useOfficeCollectionsGuide(() => true);
    expect(guide.empty.value).toBe(false);
    await flushPromises();
    expect(guide.empty.value).toBe(true);
  });

  it("is not empty when the list has collections, or could not be read", async () => {
    const some = useOfficeCollectionsGuide(() => true);
    await flushPromises();
    expect(some.empty.value).toBe(false);
    readOfficeCollections.mockResolvedValue(null);
    const unread = useOfficeCollectionsGuide(() => true);
    await flushPromises();
    expect(unread.empty.value).toBe(false);
  });

  it("forgets an empty list when the next read fails", async () => {
    readOfficeCollections.mockResolvedValue([]);
    const onList = ref(true);
    const guide = useOfficeCollectionsGuide(() => onList.value);
    await flushPromises();
    expect(guide.empty.value).toBe(true);
    onList.value = false;
    await flushPromises();
    readOfficeCollections.mockResolvedValue(null);
    onList.value = true;
    await flushPromises();
    expect(guide.empty.value).toBe(false);
  });

  it("does not use the answer to an earlier read that comes after a later one", async () => {
    const answers: ((rows: { slug: string }[]) => void)[] = [];
    readOfficeCollections.mockReturnValueOnce(new Promise((resolve) => answers.push(resolve)));
    const onList = ref(true);
    const guide = useOfficeCollectionsGuide(() => onList.value);
    onList.value = false;
    await flushPromises();
    onList.value = true;
    await flushPromises();
    expect(guide.empty.value).toBe(false);
    answers[0]?.([]);
    await flushPromises();
    expect(guide.empty.value).toBe(false);
  });

  it("starts on the request and goes to the chat", async () => {
    const guide = useOfficeCollectionsGuide(() => true);
    await guide.start("Make a collection.");
    expect(startOfficeRequest.mock.calls[0]?.[0]).toBe("Make a collection.");
    expect(push).toHaveBeenCalledWith({ name: OFFICE_ROUTE });
    expect(guide.full.value).toBe(false);
  });

  it("stays and says so when there is no room for the conversation", async () => {
    startOfficeRequest.mockResolvedValue("full");
    const guide = useOfficeCollectionsGuide(() => true);
    await guide.start("Make a collection.");
    expect(push).not.toHaveBeenCalled();
    expect(guide.full.value).toBe(true);
  });

  describe("when the user leaves the list while an example is starting", () => {
    const startAndLeave = async () => {
      const onList = ref(true);
      const guide = useOfficeCollectionsGuide(() => onList.value);
      let answer: (outcome: string) => void = vi.fn();
      startOfficeRequest.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      const starting = guide.start("Make a collection.");
      const wanted = (): boolean | undefined => startOfficeRequest.mock.calls[0]?.[1]();
      expect(wanted()).toBe(true);
      onList.value = false;
      await flushPromises();
      expect(wanted()).toBe(false);
      return { onList, guide, wanted, finish: (outcome: string) => (answer(outcome), starting) };
    };

    it("does not want it again on coming back", async () => {
      const { onList, wanted } = await startAndLeave();
      onList.value = true;
      await flushPromises();
      expect(wanted()).toBe(false);
    });

    it("starts another one on coming back, which the end of the first does not touch", async () => {
      const { onList, guide, finish } = await startAndLeave();
      onList.value = true;
      await flushPromises();
      expect(guide.busy.value).toBe(false);
      startOfficeRequest.mockReturnValueOnce(new Promise(() => undefined));
      void guide.start("Make another one.");
      expect(startOfficeRequest.mock.calls[1]?.[0]).toBe("Make another one.");
      expect(startOfficeRequest.mock.calls[1]?.[1]()).toBe(true);
      await finish("full");
      expect(guide.busy.value).toBe(true);
      expect(guide.full.value).toBe(false);
      expect(push).not.toHaveBeenCalled();
    });
  });

  it("goes nowhere when the request was dropped", async () => {
    startOfficeRequest.mockResolvedValue("dropped");
    const guide = useOfficeCollectionsGuide(() => true);
    await guide.start("Make a collection.");
    expect(push).not.toHaveBeenCalled();
    expect(guide.full.value).toBe(false);
  });
});

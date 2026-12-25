// What the user wants done, written on the Overview (#4361).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import RequestBox from "../../../../src/components/overview/RequestBox.vue";
import { workRequest } from "../../../../src/composables/workRequest";

const fetched = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
beforeEach(() => {
  Object.assign(workRequest, { text: "", isSending: false, outcome: null });
  fetched.mockReset().mockResolvedValue(new Response("{}"));
  vi.stubGlobal("fetch", fetched);
});
afterEach(() => vi.unstubAllGlobals());

const box = () => {
  const wrapper = mount(RequestBox);
  const text = () => wrapper.get<HTMLTextAreaElement>("[data-testid=request-text]");
  return {
    wrapper,
    text,
    send: async (said: string) => {
      await text().setValue(said);
      await wrapper.get("form").trigger("submit");
      await flushPromises();
    },
    outcome: () => wrapper.find("[data-testid=request-outcome]"),
  };
};

it("sends what was written, says that it arrived, and is empty for the next", async () => {
  const { send, text, outcome } = box();
  await send(" Make it dark ");
  expect(fetched).toHaveBeenCalledTimes(1);
  expect(fetched.mock.calls[0]?.[0]).toBe("/api/work-request");
  expect(JSON.parse(String(fetched.mock.calls[0]?.[1]?.body))).toEqual({ text: "Make it dark" });
  expect(outcome().text()).toContain("Received");
  expect(text().element.value).toBe("");
});

it.each([
  ["refused", () => fetched.mockResolvedValue(new Response("{}", { status: 500 })), "could not be started"],
  ["unanswered", () => fetched.mockRejectedValue(new Error("gone")), "not certain"],
])("keeps the text when it is %s, also over leaving the page", async (_what, happens, said) => {
  happens();
  const first = box();
  await first.send("Make it dark");
  expect(first.outcome().text()).toContain(said);
  first.wrapper.unmount();
  expect(box().text().element.value).toBe("Make it dark");
});

it("sends nothing that is empty, and nothing twice", async () => {
  const { send, wrapper } = box();
  await send("  ");
  expect(fetched).not.toHaveBeenCalled();
  expect(wrapper.get("[data-testid=request-send]").attributes("disabled")).toBeDefined();
  fetched.mockReturnValue(new Promise(() => undefined));
  await send("Make it dark");
  await wrapper.get("form").trigger("submit");
  expect(fetched).toHaveBeenCalledTimes(1);
  expect(wrapper.get("[data-testid=request-send]").attributes("disabled")).toBeDefined();
});

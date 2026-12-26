// What the user wants done, written on the Overview (#4361).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import RequestBox from "../../../../src/components/overview/RequestBox.vue";
import { MAX_REQUEST_CHARS } from "../../../../common/workRequest";
import { workRequest } from "../../../../src/composables/workRequest";

const fetched = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const answered = (answer: string, status = 200) => new Response(JSON.stringify({ answer }), { status });
beforeEach(() => {
  Object.assign(workRequest, { text: "", isSending: false, outcome: null });
  fetched.mockReset().mockResolvedValue(answered("sent"));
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
  expect(outcome().attributes("role")).toBe("status");
  expect(text().element.value).toBe("");
  await text().setValue("And fast");
  expect(outcome().exists()).toBe(false);
});

it.each([
  ["refused", () => fetched.mockResolvedValue(answered("refused", 500)), "could not be started"],
  ["turned down", () => fetched.mockResolvedValue(new Response("", { status: 403 })), "could not be started"],
  ["not taken yet", () => fetched.mockResolvedValue(answered("waiting", 503)), "Look at its cell"],
  ["answered in no known way", () => fetched.mockResolvedValue(new Response("{}")), "not certain"],
  ["answered by a proxy", () => fetched.mockResolvedValue(new Response("", { status: 502 })), "not certain"],
  ["unanswered", () => fetched.mockRejectedValue(new Error("gone")), "not certain"],
])("keeps the text when it is %s, also over leaving the page", async (_what, happens, said) => {
  happens();
  const first = box();
  await first.send("Make it dark");
  expect(first.outcome().text()).toContain(said);
  expect(first.outcome().attributes("role")).toBe("alert");
  await first.text().setValue("Make it dark");
  expect(first.outcome().exists()).toBe(true);
  first.wrapper.unmount();
  expect(box().text().element.value).toBe("Make it dark");
});

it("sends nothing that is empty, and nothing twice", async () => {
  const { send, wrapper } = box();
  await send("  ");
  expect(fetched).not.toHaveBeenCalled();
  expect(wrapper.get("[data-testid=request-send]").attributes("aria-disabled")).toBe("true");
  fetched.mockReturnValue(new Promise(() => undefined));
  await send("Make it dark");
  await wrapper.get("form").trigger("submit");
  expect(fetched).toHaveBeenCalledTimes(1);
  expect(wrapper.get("[data-testid=request-send]").attributes("aria-disabled")).toBe("true");
});

it("keeps the whole of a text that is too long, says so, and sends it once it is short enough", async () => {
  const { send, text, wrapper } = box();
  const note = () => wrapper.find("[data-testid=request-too-long]");
  const longest = "a".repeat(MAX_REQUEST_CHARS);
  await send(`${longest}END`);
  expect(fetched).not.toHaveBeenCalled();
  expect(text().attributes("maxlength")).toBeUndefined();
  expect(text().element.value).toBe(`${longest}END`);
  expect(note().text()).toContain(String(MAX_REQUEST_CHARS + "END".length));
  expect(text().attributes("aria-describedby")).toContain(note().attributes("id"));
  expect(wrapper.get("[data-testid=request-send]").attributes("aria-disabled")).toBe("true");
  await text().setValue(` ${longest} `);
  expect(note().exists()).toBe(false);
  await send(` ${longest} `);
  expect(fetched).toHaveBeenCalledTimes(1);
});

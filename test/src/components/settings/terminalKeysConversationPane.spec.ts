import { describe, it, expect, afterEach, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import TerminalKeysSection from "../../../../src/components/settings/TerminalKeysSection.vue";
import { arrivesOverTerminal, conversationPaneCoversTerminal, setConversationPaneCoversTerminal } from "../../../../src/composables/conversationPaneCover";

const FIELD = 'input[aria-label="Conversation pane covers the terminal"]';

describe("Terminal keys: where the conversation pane opens", () => {
  afterEach(() => {
    setConversationPaneCoversTerminal(undefined);
    vi.unstubAllGlobals();
  });

  it("starts unticked, and saves the tick the server echoes", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: { body?: string }) => ({ ok: true, json: async () => JSON.parse(init?.body ?? "{}") }));
    vi.stubGlobal("fetch", fetchMock);
    const box = mount(TerminalKeysSection).get<HTMLInputElement>(FIELD);
    expect(box.element.checked).toBe(false);
    await box.setValue(true);
    await flushPromises();
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1]?.body ?? "{}")).toEqual({ conversationPaneCoversTerminal: true });
    expect(conversationPaneCoversTerminal.value).toBe(true);
  });

  it("goes back to the setting in force when the save is refused", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false })),
    );
    const box = mount(TerminalKeysSection).get<HTMLInputElement>(FIELD);
    await box.setValue(true);
    await flushPromises();
    expect(box.element.checked).toBe(false);
    expect(conversationPaneCoversTerminal.value).toBe(false);
  });

  it.each([undefined, null, "true", 1, false])("reads %s as beside the terminal", (value) => {
    setConversationPaneCoversTerminal(value);
    expect(arrivesOverTerminal("transcript")).toBe(false);
  });

  it("covers the terminal with the conversation alone", () => {
    setConversationPaneCoversTerminal(true);
    expect(arrivesOverTerminal("transcript")).toBe(true);
    expect(arrivesOverTerminal("canvas")).toBe(false);
    expect(arrivesOverTerminal(null)).toBe(false);
  });
});

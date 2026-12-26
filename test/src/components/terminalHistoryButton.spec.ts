import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import TerminalHistoryButton from "../../../src/components/TerminalHistoryButton.vue";

const OUTPUT = Array.from({ length: 300 }, (_, i) => `line ${i + 1}`).join("\n");
const inBody = (testId: string) => document.body.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const boxText = (): string | null => {
  const box = inBody("terminal-history-text");
  return box instanceof HTMLTextAreaElement ? box.value : null;
};

const fetchMock = vi.fn<(url: string) => Promise<Response>>();
const answer = (body: unknown, status = 200) => fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));

let wrapper: VueWrapper | null = null;
async function press(readBrowserBuffer = () => "browser buffer") {
  wrapper = mount(TerminalHistoryButton, { props: { sessionId: "s1", running: true, readBrowserBuffer }, attachTo: document.body });
  const button = wrapper.get<HTMLElement>('[data-testid="terminal-history-open"]');
  button.element.focus();
  await button.trigger("click");
  await flushPromises();
  return wrapper;
}

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("TerminalHistoryButton", () => {
  it("opens everything the session's terminal holds, with the keyboard in the text", async () => {
    answer({ text: OUTPUT });
    await press();
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/terminal/s1/history");
    expect(boxText()).toBe(OUTPUT);
    expect(document.activeElement).toBe(inBody("terminal-history-text"));
  });

  it("starts the reader at the end, where the latest output is", async () => {
    // The browser scrolls somewhere on focus; jsdom does not, so the stub does.
    vi.spyOn(HTMLTextAreaElement.prototype, "scrollHeight", "get").mockReturnValue(1000);
    vi.spyOn(HTMLTextAreaElement.prototype, "focus").mockImplementation(function (this: HTMLTextAreaElement) {
      this.scrollTop = 500;
    });
    answer({ text: OUTPUT });
    await press();
    const box = inBody("terminal-history-text");
    expect(box instanceof HTMLTextAreaElement ? [box.selectionStart, box.selectionEnd, box.scrollTop] : null).toEqual([OUTPUT.length, OUTPUT.length, 1000]);
  });

  it("shows the browser's own buffer for a session without tmux", async () => {
    answer({ text: null });
    await press();
    expect(boxText()).toBe("browser buffer");
  });

  it.each([
    ["the server refuses", () => answer({ error: "no such session" }, 404)],
    ["the answer is not one", () => answer({ screen: "x" })],
    ["the request fails", () => fetchMock.mockRejectedValue(new Error("offline"))],
  ])("says so when %s, and offers nothing to copy", async (_name, arrange) => {
    arrange();
    await press();
    expect(inBody("terminal-history")?.querySelector('[role="alert"]')?.textContent).toContain("Could not read");
    expect([boxText(), inBody("terminal-history-copy")]).toEqual([null, null]);
  });

  it("says that there is no output yet", async () => {
    answer({ text: "" });
    await press();
    expect(inBody("terminal-history")?.textContent).toContain("no output yet");
    expect(inBody("terminal-history-copy")).toBeNull();
  });

  it("copies all of it, and selects it where there is no clipboard", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    answer({ text: OUTPUT });
    await press();
    inBody("terminal-history-copy")?.click();
    await flushPromises();
    expect(writeText).toHaveBeenCalledWith(OUTPUT);
    expect(inBody("terminal-history")?.textContent).toContain("Copied");

    vi.stubGlobal("navigator", {});
    inBody("terminal-history-copy")?.click();
    await flushPromises();
    const box = inBody("terminal-history-text");
    expect(box instanceof HTMLTextAreaElement ? box.selectionEnd - box.selectionStart : 0).toBe(OUTPUT.length);
  });

  it("closes on Escape and gives the keyboard back", async () => {
    answer({ text: OUTPUT });
    const w = await press();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await flushPromises();
    expect(inBody("terminal-history")).toBeNull();
    expect(document.activeElement).toBe(w.get('[data-testid="terminal-history-open"]').element);
  });

  it("shows nothing when the cell moved to another session while it was read", async () => {
    const respond: ((response: Response) => void)[] = [];
    fetchMock.mockReturnValue(new Promise((resolve) => respond.push(resolve)));
    const w = await press();
    await w.setProps({ sessionId: "s2" });
    respond[0]?.(new Response(JSON.stringify({ text: "of s1" })));
    await flushPromises();
    expect(inBody("terminal-history")).toBeNull();
  });
});

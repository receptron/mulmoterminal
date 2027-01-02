// The handler on a REAL xterm: that its selection coordinates mean what ./promptSelection assumes is
// the part a test of the rules alone cannot show (#4427).
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { Terminal } from "@xterm/xterm";
import { makePromptSelectionDeleteHandler, type DeleteKeyEvent } from "../../../src/composables/promptSelectionDelete";

// xterm's Terminal.open() reaches for browser APIs jsdom omits.
beforeAll(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

const COLS = 30;
const ROWS = 8;
const BORDER = "─".repeat(COLS);
const PROMPT_ROW = 4;
const ALT_BUFFER_ON = "\x1b[?1049h";
const CURSOR_IN_PROMPT = `\x1b[${PROMPT_ROW + 1};5H`;
const CLAUDE_MODES = [1000, 1002, 1003, 1006];
const TMUX_MODES = [1000, 1002, 1006];
const BACKSPACE = "\x7f";

const openTerminals: Terminal[] = [];
afterEach(() => {
  openTerminals.splice(0).forEach((term) => term.dispose());
  document.body.replaceChildren();
});

async function setup(prompt: string, { modes = CLAUDE_MODES, prefix = ALT_BUFFER_ON } = {}) {
  const term = new Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true });
  openTerminals.push(term);
  term.open(document.body.appendChild(document.createElement("div")));
  const screen = ["Claude Code", "", "hello there", BORDER, prompt, "  second row", BORDER, "  auto mode"].join("\r\n");
  await new Promise<void>((resolve) => term.write(prefix + screen + CURSOR_IN_PROMPT, resolve));
  const sent: string[] = [];
  const handler = makePromptSelectionDeleteHandler(term, new Set(modes), (data) => sent.push(data));
  const press = (over: Partial<DeleteKeyEvent> = {}): { passedOn: boolean; prevented: boolean } => {
    const preventDefault = vi.fn();
    const event = { type: "keydown", key: "Backspace", ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, isComposing: false, preventDefault };
    return { passedOn: handler({ ...event, ...over }), prevented: preventDefault.mock.calls.length > 0 };
  };
  return { term, sent, press };
}

describe("Backspace on a selection in the input box", () => {
  it("reports the drag around the key, the key before the release, and drops the highlight", async () => {
    const { term, sent, press } = await setup("❯ The quick brown fox");
    term.select(6, PROMPT_ROW, 5);
    expect(term.getSelection()).toBe("quick");
    expect(press()).toEqual({ passedOn: false, prevented: true });
    expect(sent).toEqual(["\x1b[<0;7;5M", "\x1b[<32;11;5M", BACKSPACE, "\x1b[<0;11;5m"]);
    expect(term.hasSelection()).toBe(false);
  });

  it("sends Delete's own bytes for Delete", async () => {
    const { term, sent, press } = await setup("❯ The quick brown fox");
    term.select(6, PROMPT_ROW, 5);
    press({ key: "Delete" });
    expect(sent[2]).toBe("\x1b[3~");
  });

  it("ends on the second half of a wide character", async () => {
    const { term, sent, press } = await setup("❯ 今日は良い天気");
    term.select(8, PROMPT_ROW, 4);
    expect(term.getSelection()).toBe("良い");
    press();
    expect(sent.slice(0, 2)).toEqual(["\x1b[<0;9;5M", "\x1b[<32;12;5M"]);
  });

  it("spans rows", async () => {
    const { term, sent, press } = await setup("❯ The quick brown fox");
    term.select(6, PROMPT_ROW, COLS + 2);
    press();
    expect(sent.slice(0, 2)).toEqual(["\x1b[<0;7;5M", "\x1b[<32;8;6M"]);
  });
});

describe("leaves the key alone", () => {
  const selectWord = (term: Terminal) => term.select(6, PROMPT_ROW, 5);

  it.each<[string, { modes?: number[]; prefix?: string }, (term: Terminal) => void, Partial<DeleteKeyEvent>]>([
    ["with nothing selected", {}, () => {}, {}],
    ["when only tmux asked for the mouse", { modes: TMUX_MODES }, selectWord, {}],
    ["in the normal buffer", { prefix: "" }, selectWord, {}],
    ["when the selection is in the conversation", {}, (term) => term.select(0, 2, 5), {}],
    ["for another key", {}, selectWord, { key: "a" }],
    ["with a modifier", {}, selectWord, { altKey: true }],
    ["on keyup", {}, selectWord, { type: "keyup" }],
    ["while the IME is composing", {}, selectWord, { isComposing: true }],
  ])("%s", async (_name, options, select, key) => {
    const { term, sent, press } = await setup("❯ The quick brown fox", options);
    select(term);
    const hadSelection = term.hasSelection();
    expect(press(key)).toEqual({ passedOn: true, prevented: false });
    expect(sent).toEqual([]);
    expect(term.hasSelection()).toBe(hadSelection);
  });
});

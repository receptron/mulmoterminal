// The handler on a REAL xterm: that its selection coordinates mean what ./promptSelection assumes is
// the part a test of the rules alone cannot show (#4427).
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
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

async function setup(prompt: string, { modes = CLAUDE_MODES, prefix = ALT_BUFFER_ON, secondRow = "  second row" } = {}) {
  const term = new Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true });
  openTerminals.push(term);
  term.open(document.body.appendChild(document.createElement("div")));
  const screen = ["Claude Code", "", "hello there", BORDER, prompt, secondRow, BORDER, "  auto mode"].join("\r\n");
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

it("reports text that wraps by itself onto the next row", async () => {
  const { term, sent, press } = await setup(`❯ ${"a".repeat(COLS)}`);
  const wrappedFrom = PROMPT_ROW - 1; // the extra row scrolls the screen up by one
  term.select(COLS - 2, wrappedFrom, 4);
  expect(term.getSelection()).toBe("aaaa");
  press();
  expect(sent.slice(0, 2)).toEqual([`\x1b[<0;${COLS - 1};4M`, "\x1b[<32;2;5M"]);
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

// Real mouse gestures: a column selection only exists as one, `select()` cannot make it.
describe("a selection whose shape the reported cells cannot carry", () => {
  const CELL_PX = 10;
  const MEASURED_CHARS = 32; // xterm measures a run of this many to get one cell's width

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(CELL_PX * MEASURED_CHARS);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(CELL_PX);
  });
  afterEach(() => vi.restoreAllMocks());
  const PROMPT = "❯ abcde";

  async function dragOver(from: [number, number], to: [number, number], altKey: boolean, [prompt, secondRow] = [PROMPT, "  second row"]) {
    const setUp = await setup(prompt, { secondRow });
    const screen = setUp.term.element?.querySelector<HTMLElement>(".xterm-screen");
    if (!screen) throw new Error("xterm did not create .xterm-screen");
    screen.getBoundingClientRect = () => new DOMRect(0, 0, COLS * CELL_PX, ROWS * CELL_PX);
    const fire = (target: EventTarget, type: string, [col, row]: [number, number]) =>
      target.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          button: 0,
          buttons: 1,
          detail: 1,
          altKey,
          clientX: col * CELL_PX + 1,
          clientY: row * CELL_PX + 1,
        }),
      );
    fire(screen, "mousedown", from);
    fire(document, "mousemove", to);
    fire(document, "mouseup", to);
    return setUp;
  }

  it.each<[string, [number, number], [number, number]]>([
    ["rightwards", [4, PROMPT_ROW], [7, PROMPT_ROW + 1]],
    ["leftwards to the first column", [4, PROMPT_ROW], [0, PROMPT_ROW + 1]],
  ])("is not reported for a column drag %s", async (_name, from, to) => {
    const { term, sent, press } = await dragOver(from, to, true);
    expect(term.hasSelection()).toBe(true);
    expect(press()).toEqual({ passedOn: true, prevented: false });
    expect(sent).toEqual([]);
  });

  it("is not reported for a column drag whose text is also that of the ordinary one", async () => {
    const { term, sent, press } = await dragOver([6, PROMPT_ROW], [3, PROMPT_ROW + 1], true, ["❯ xabcabc", "  a  atail"]);
    expect(term.getSelection()).toBe("abc\n  a");
    press();
    expect(sent).toEqual([]);
  });

  it("is reported for the same drag without Alt", async () => {
    const { sent, press } = await dragOver([4, PROMPT_ROW], [7, PROMPT_ROW + 1], false);
    press();
    expect(sent).toHaveLength(4);
  });
});

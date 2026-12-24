// An edit the editor makes itself, with no `input` event, counts as entered in the screen (leavingScreen.ts).
import { afterEach, expect, it, vi } from "vitest";
import { EditorView } from "codemirror";
import { leavingLosesInput } from "../../../src/composables/leavingScreen";
import { mountOpenFile, opened, serve } from "../../helpers/openFileServer";

vi.mock("../../../src/composables/usePubSub", () => ({
  usePubSub: () => ({ subscribe: () => () => {}, onReconnect: () => () => {} }),
}));
const EMPTY_RECT = { x: 0, y: 0, top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, toJSON: () => ({}) };
Range.prototype.getClientRects = () => Object.assign([EMPTY_RECT], { item: () => EMPTY_RECT });
Range.prototype.getBoundingClientRect = () => EMPTY_RECT;

afterEach(() => document.body.replaceChildren());

it.each([
  ["the Files screen", "<main></main>", true],
  ["the pane beside a terminal", "<main data-grid-view></main>", false],
])("Enter in %s", async (_where, markup, counts) => {
  serve({});
  const { file, unmount } = mountOpenFile();
  document.body.innerHTML = `<div id="app">${markup}</div>`;
  const host = document.querySelector("main");
  if (!host) throw new Error("no host");
  file.attach(host);
  await opened(file);
  expect(leavingLosesInput()).toBe(false);
  const content = host.querySelector<HTMLElement>(".cm-content");
  if (!content) throw new Error("no editor");
  const input = vi.fn();
  window.addEventListener("input", input);
  content.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, bubbles: true, cancelable: true }));
  window.removeEventListener("input", input);
  expect(EditorView.findFromDOM(content)?.state.doc.lines).toBe(2);
  expect(input).not.toHaveBeenCalled();
  expect(leavingLosesInput()).toBe(counts);
  unmount();
});

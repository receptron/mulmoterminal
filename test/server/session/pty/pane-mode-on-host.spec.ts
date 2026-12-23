// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import type { PaneModeState } from "../../../../server/infra/process/tmux-pane-mode";
import { fakePtyEntry } from "../../../helpers/fakePtyEntry";

const tmux = vi.hoisted(() => ({ inCopyMode: true }));
vi.mock("../../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  tmuxIsPsmux: () => false,
  tmuxTypeIntoSession: () => {
    tmux.inCopyMode = false;
    return "written";
  },
}));
const { ptys } = await import("../../../../server/session/registry.js");
const { setOnTypedByName, writeForHost } = await import("../../../../server/session/write-to-session.js");
const { startPaneModeWatch } = await import("../../../../server/session/pty/pane-mode-on-host.js");

const ID = "s-pane-mode";
afterEach(() => {
  setOnTypedByName(null);
  ptys.delete(ID);
  vi.useRealTimers();
});

it("tells the browser that what the host typed closed copy-mode, and gives it its paste marks back", async () => {
  vi.useFakeTimers();
  const sent: string[] = [];
  ptys.set(ID, fakePtyEntry({ tmux: true }));
  const watch = startPaneModeWatch({
    modeOf: async (): Promise<PaneModeState> => ({ inCopyMode: tmux.inCopyMode, atTop: false }),
    entryOf: () => ({ term: { pid: 1 }, ws: { readyState: 1, OPEN: 1, send: (frame: string) => void sent.push(frame), close: () => undefined } }),
    bracketedPasteOf: () => true,
    isElsewhere: () => false,
  });
  watch.requestFreshCheck(ID);
  await vi.runAllTimersAsync();
  expect(sent.map((frame) => JSON.parse(frame))).toEqual([{ type: "paneMode", inCopyMode: true, atTop: false }]);
  writeForHost(ID, "x");
  await vi.runAllTimersAsync();
  expect(sent.slice(1).map((frame) => JSON.parse(frame))).toEqual([
    { type: "paneMode", inCopyMode: false, atTop: false },
    { type: "output", data: "\u001b[?2004h" },
  ]);
});

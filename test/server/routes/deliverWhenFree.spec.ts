// @vitest-environment node
// A line of the host's own waits for text left in the input box, and is not lost to that wait (#4264).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTerminalInputSender } from "../../../server/backends/remoteHost/terminalInput.js";
import { DELIVERY_ATTEMPTS, DELIVERY_RETRY_MS, LEFT_TEXT_ATTEMPTS, deliverWhenFree, until, type DeliveryDeps } from "../../../server/routes/deliverWhenFree.js";
import { LEFT_TEXT_HOLD_MS, noteBox, textLeftInBox } from "../../../server/session/left-in-box.js";

const ID = "11111111-2222-4333-8444-555555555565";
const PASTE = "\x1b[200~the result\x1b[201~";

let written: string[];
let attempts: number;
let dialogOpen: boolean;
let onSleep: () => void;
let deps: DeliveryDeps;

beforeEach(() => {
  vi.useFakeTimers();
  [written, attempts, dialogOpen, onSleep] = [[], 0, false, () => undefined];
  const send = createTerminalInputSender({
    writeToSession: (_id, chunk) => (written.push(chunk), "written"),
    noteBox,
    scheduleSubmit: (submit) => submit(),
  });
  deps = {
    openQuestion: async () => null,
    permissionPending: () => dialogOpen,
    textLeft: textLeftInBox,
    runsUnopened: () => false,
    send: (...of) => ((attempts += 1), send(...of)),
    sleep: async (ms) => {
      vi.advanceTimersByTime(ms);
      onSleep();
    },
  };
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  noteBox(ID, false);
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const deliver = (): Promise<boolean> =>
  deliverWhenFree(
    deps,
    ID,
    "the result",
    until(() => false),
    "test",
  );

it("submits what it typed, which its own text in the box does not hold back", async () => {
  await deliver();
  expect(written).toEqual([PASTE, "\r"]);
  expect(textLeftInBox(ID)).toBe(false);
});

it("is typed after text that was left at the end of a long wait for a dialog", async () => {
  dialogOpen = true;
  onSleep = () => {
    if (attempts !== DELIVERY_ATTEMPTS - 1) return;
    dialogOpen = false;
    noteBox(ID, true);
  };
  await deliver();
  expect(written).toEqual([PASTE, "\r"]);
  expect(attempts).toBeGreaterThanOrEqual(DELIVERY_ATTEMPTS - 1 + LEFT_TEXT_HOLD_MS / DELIVERY_RETRY_MS);
});

it("is typed after text that a send before it in the queue left during its last attempt", async () => {
  dialogOpen = true;
  onSleep = () => {
    dialogOpen = attempts < DELIVERY_ATTEMPTS - 1;
  };
  const { send } = deps;
  deps.send = (...of) => {
    if (attempts === DELIVERY_ATTEMPTS - 1) noteBox(ID, true);
    return send(...of);
  };
  await deliver();
  expect(written).toEqual([PASTE, "\r"]);
});

it("gives up on a box that somebody's text is left in again and again", async () => {
  noteBox(ID, true);
  onSleep = () => noteBox(ID, true);
  await deliver();
  expect(written).toEqual([]);
  expect(attempts).toBe(DELIVERY_ATTEMPTS + LEFT_TEXT_ATTEMPTS);
});

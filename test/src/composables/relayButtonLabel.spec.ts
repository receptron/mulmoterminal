import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { registerCellSlotNumbers } from "../../../src/composables/cellSlotNumbers";
import { partnerShortName, relayButtonLabel } from "../../../src/composables/relayButtonLabel";
import { someoneElsewhere } from "../../../src/composables/useRelayButton";
import type { SlotInfo } from "../../../src/composables/readableSlot";

let withdrawCellNumbers: (() => void) | null = null;
// A grid cell's key names it by its id; the grid answers which number that cell has now. These
// specs stand in for the grid with a fixed table, so a label cannot pass by reading the key itself.
const KEY = (n: number): string => `cell-${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
const CELL_NUMBERS = new Map([1, 2, 3, 4, 5, 7, 9, 12].map((n) => [KEY(n), n]));
beforeAll(() => {
  withdrawCellNumbers = registerCellSlotNumbers((key) => CELL_NUMBERS.get(key) ?? null);
});
afterAll(() => withdrawCellNumbers?.());

const slot = (key: string, agent: SlotInfo["agent"] = "codex", cwd: string | null = "/r"): SlotInfo => ({ key, sessionId: `s-${key}`, agent, cwd });

describe("relayButtonLabel", () => {
  it("is null with no partner, so the button is not drawn", () => {
    expect(relayButtonLabel([])).toBeNull();
  });

  it("names the one partner", () => {
    expect(relayButtonLabel([slot(KEY(4))])).toEqual({ kind: "one", name: "codex #4" });
  });

  it("counts several", () => {
    expect(relayButtonLabel([slot(KEY(4)), slot(KEY(7), "claude")])).toEqual({ kind: "many", count: 2 });
  });
});

describe("partnerShortName", () => {
  it.each([
    [KEY(4), "codex", "codex #4"],
    [KEY(12), "claude", "claude #12"],
    ["single", "cursor", "cursor"],
  ] as const)("%s running %s → %s", (key, agent, expected) => expect(partnerShortName(slot(key, agent))).toBe(expected));
});

describe("someoneElsewhere", () => {
  it("is true only for another terminal in a different, known directory", () => {
    expect(someoneElsewhere([slot(KEY(1)), slot(KEY(2))], KEY(1), "/r")).toBe(false);
    expect(someoneElsewhere([slot(KEY(1)), slot(KEY(2), "codex", "/r-wt")], KEY(1), "/r")).toBe(true);
    expect(someoneElsewhere([slot(KEY(1), "codex", "/elsewhere")], KEY(1), "/r")).toBe(false);
    expect(someoneElsewhere([slot(KEY(1)), slot(KEY(2), "codex", null)], KEY(1), "/r")).toBe(false);
    expect(someoneElsewhere([slot(KEY(1)), slot(KEY(2), "codex", "/r-wt")], KEY(1), null)).toBe(false);
  });
});

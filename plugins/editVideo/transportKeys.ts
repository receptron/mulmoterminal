// Which transport action a key press on the card asks for, as an editor like Premiere binds them. Pure.

export type TransportAction =
  | { kind: "toggle" }
  | { kind: "shuttle"; direction: ShuttleDirection }
  | { kind: "frame"; direction: FrameDirection }
  | { kind: "markIn" }
  | { kind: "markOut" }
  | { kind: "cutMarked" };

export type ShuttleDirection = -1 | 0 | 1;
export type FrameDirection = -1 | 1;

export interface TransportKey {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  /** The press landed in something the user types into. */
  inField: boolean;
  /** The press landed on a control that takes Space or the arrows itself: a button, a slider, a timeline handle. */
  onControl: boolean;
}

const LETTERS: Record<string, TransportAction> = {
  j: { kind: "shuttle", direction: -1 },
  k: { kind: "shuttle", direction: 0 },
  l: { kind: "shuttle", direction: 1 },
  i: { kind: "markIn" },
  o: { kind: "markOut" },
};

// Keys a focused control already answers: Space presses a button, the arrows move a slider or a handle.
const CONTROL_KEYS: Record<string, TransportAction> = {
  " ": { kind: "toggle" },
  ArrowLeft: { kind: "frame", direction: -1 },
  ArrowRight: { kind: "frame", direction: 1 },
};

const CUT_KEYS = new Set(["Delete", "Backspace"]);

export function transportActionOf(press: TransportKey): TransportAction | null {
  if (press.inField || press.metaKey || press.ctrlKey || press.altKey) return null;
  if (CUT_KEYS.has(press.key)) return { kind: "cutMarked" };
  const controlAction = CONTROL_KEYS[press.key];
  if (controlAction) return press.onControl ? null : controlAction;
  return LETTERS[press.key.toLowerCase()] ?? null;
}

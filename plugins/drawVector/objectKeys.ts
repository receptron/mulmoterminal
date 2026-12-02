// What a key press on the drawVector card does to the selected objects: Delete or Backspace removes
// them, Cmd/Ctrl+D duplicates the one selected. Inside a field the key is the field's. Pure.

export type ObjectKeyAction = "remove" | "duplicate";

export interface ObjectKey {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  /** The press landed in something the user types into. */
  inField: boolean;
}

export function objectKeyAction(press: ObjectKey): ObjectKeyAction | null {
  if (press.inField || press.altKey) return null;
  const command = press.metaKey || press.ctrlKey;
  if (!command && (press.key === "Delete" || press.key === "Backspace")) return "remove";
  if (command && press.key.toLowerCase() === "d") return "duplicate";
  return null;
}

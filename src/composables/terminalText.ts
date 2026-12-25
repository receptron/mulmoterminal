import type { IBuffer } from "@xterm/xterm";

/** A terminal buffer, scrollback and viewport, as plain text without the empty rows under the last one.
 *  `joinWrapped` puts a line the terminal wrapped back into one instead of returning each row on its own. */
export function bufferText(buffer: Pick<IBuffer, "length" | "getLine">, { joinWrapped = false } = {}): string {
  const rows = Array.from({ length: buffer.length }, (_, i) => {
    const row = buffer.getLine(i);
    const continues = i === 0 || (joinWrapped && row?.isWrapped === true);
    return `${continues ? "" : "\n"}${row?.translateToString(true) ?? ""}`;
  });
  return rows.join("").trimEnd();
}

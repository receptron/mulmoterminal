import type { ILink } from "@xterm/xterm";
import type { RowLink } from "./terminalWrappedRows";

/** Where a link found in joined rows is drawn: `firstLine` is the buffer line of the first of those rows. */
export const drawnRowLink = ({ text, start, end }: RowLink, firstLine: number): Pick<ILink, "text" | "range" | "decorations"> => ({
  text,
  range: { start: { x: start.x, y: firstLine + start.row }, end: { x: end.x, y: firstLine + end.row } },
  decorations: { pointerCursor: true, underline: true },
});

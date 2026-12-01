import type { ToolResult } from "gui-chat-protocol";
import { isRecord } from "../../common/isRecord.js";
import { readDrawing, type Drawing } from "./drawing.js";
import { describeObjects, type DrawingData } from "./drawingData.js";

function describe(drawing: Drawing, problems: readonly string[]): string {
  const title = drawing.title === undefined ? "" : ` ${JSON.stringify(drawing.title)}`;
  const objects = drawing.objects.length === 0 ? "no objects" : `objects, bottom first: ${describeObjects(drawing.objects)}`;
  const shown = `Showing the drawing${title}, view box ${drawing.width} x ${drawing.height}, with ${objects}.`;
  return problems.length === 0 ? shown : `${shown} Not drawn: ${problems.join("; ")}.`;
}

/** Every call draws a card: anything unusable is clamped, filled in or dropped, and the message says what was dropped. */
export function buildDrawResult(args: unknown): ToolResult<DrawingData, DrawingData> {
  const source = isRecord(args) ? args : {};
  const { drawing, problems } = readDrawing(source);
  const note = typeof source.note === "string" && source.note.trim() !== "" ? source.note.trim() : undefined;
  const data: DrawingData = { ...drawing, ...(note === undefined ? {} : { note }) };
  return {
    title: drawing.title ?? "Drawing",
    message: describe(drawing, problems),
    instructions:
      "The drawing is on the user's Canvas (out-of-range values were clamped, missing ones filled in; jsonData has what is drawn). " +
      "To change it, call again with the whole document.",
    data,
    jsonData: data,
  };
}

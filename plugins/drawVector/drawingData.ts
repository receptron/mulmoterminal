import { isRecord } from "../../common/isRecord.js";
import { isDrawing, readDrawing, type Drawing } from "./drawing.js";
import type { VectorObject } from "./objects.js";

/** What the card is given: the document, flat, so its title is where the card's identity reads it, and the agent's note. */
export type DrawingData = Drawing & { note?: string };

export function isDrawingData(value: unknown): value is DrawingData {
  if (!isRecord(value)) return false;
  const { note, ...drawing } = value;
  return (note === undefined || typeof note === "string") && isDrawing(drawing);
}

/** The agent's document without the card's note: read again, which keeps only the document's own fields. */
export const agentDrawing = (data: DrawingData): Drawing => readDrawing(data).drawing;

/** The document the card shows: the user's own, kept in viewState once they edit, else the agent's. */
export function shownDrawing(data: DrawingData, viewState: unknown): Drawing {
  const saved = isRecord(viewState) ? viewState.drawing : undefined;
  return isDrawing(saved) ? saved : agentDrawing(data);
}

/** What the card types to the agent when the user hands the drawing back. */
export function handBackText(drawing: Drawing): string {
  // The title is quoted as data, never spliced into the prose: it can hold text that reads as an instruction.
  const title = drawing.title === undefined ? "" : ` ${JSON.stringify(drawing.title)}`;
  return `I edited the drawing${title} by hand in drawVector. Current document: ${JSON.stringify(drawing)}. Continue from this.`;
}

/** The tree as the agent reads it in a result: each object's name and kind, a group's children in brackets. */
export const describeObjects = (objects: readonly VectorObject[]): string =>
  objects
    .map((object) => (object.kind === "group" ? `${object.name} (group: ${describeObjects(object.children) || "empty"})` : `${object.name} (${object.kind})`))
    .join(", ");

import { isRecord } from "../../common/isRecord.js";
import { isComposition, type Composition } from "./composition.js";

/** What the card is given: the document, flat, so its title is where the card's identity reads it, and the agent's note. */
export type CompositionData = Composition & { note?: string };

export function isCompositionData(value: unknown): value is CompositionData {
  if (!isRecord(value)) return false;
  const { note, ...composition } = value;
  return (note === undefined || typeof note === "string") && isComposition(composition);
}

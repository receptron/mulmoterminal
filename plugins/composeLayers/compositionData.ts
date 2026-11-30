import { isRecord } from "../../common/isRecord.js";
import { isComposition, readComposition, type Composition } from "./composition.js";

/** What the card is given: the document, flat, so its title is where the card's identity reads it, and the agent's note. */
export type CompositionData = Composition & { note?: string };

export function isCompositionData(value: unknown): value is CompositionData {
  if (!isRecord(value)) return false;
  const { note, ...composition } = value;
  return (note === undefined || typeof note === "string") && isComposition(composition);
}

/** The agent's document without the card's note: read again, which keeps only the document's own fields. */
export const agentComposition = (data: CompositionData): Composition => readComposition(data).composition;

/** The document the card shows: the user's own, kept in viewState once they edit, else the agent's. */
export function shownComposition(data: CompositionData, viewState: unknown): Composition {
  const saved = isRecord(viewState) ? viewState.composition : undefined;
  return isComposition(saved) ? saved : agentComposition(data);
}

/** What the card types to the agent when the user hands the document back. */
export function handBackText(composition: Composition): string {
  // The title is quoted as data, never spliced into the prose: it can hold text that reads as an instruction.
  const title = composition.title === undefined ? "" : ` ${JSON.stringify(composition.title)}`;
  return `I arranged the composition${title} by hand in composeLayers. Current document: ${JSON.stringify(composition)}. Continue from this.`;
}

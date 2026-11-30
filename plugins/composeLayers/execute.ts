import type { ToolResult } from "gui-chat-protocol";
import { isRecord } from "../../common/isRecord.js";
import { readComposition, type Composition } from "./composition.js";
import type { CompositionData } from "./compositionData.js";

function describeLayers(composition: Composition): string {
  if (composition.layers.length === 0) return "no layers";
  const listed = composition.layers.map((layer) => `${layer.name} (${layer.kind})`).join(", ");
  return `${composition.layers.length} layers, bottom first: ${listed}`;
}

function describe(composition: Composition, problems: readonly string[]): string {
  const title = composition.title === undefined ? "" : ` ${JSON.stringify(composition.title)}`;
  const shown = `Showing the composition${title}, ${composition.width} x ${composition.height} px, with ${describeLayers(composition)}.`;
  return problems.length === 0 ? shown : `${shown} Not drawn: ${problems.join("; ")}.`;
}

/** Every call draws a card: anything unusable is clamped, filled in or dropped, and the message says what was dropped. */
export function buildComposeResult(args: unknown): ToolResult<CompositionData, CompositionData> {
  const source = isRecord(args) ? args : {};
  const { composition, problems } = readComposition(source);
  const note = typeof source.note === "string" && source.note.trim() !== "" ? source.note.trim() : undefined;
  const data: CompositionData = { ...composition, ...(note === undefined ? {} : { note }) };
  return {
    title: composition.title ?? "Composition",
    message: describe(composition, problems),
    instructions:
      "The composition is on the user's Canvas (out-of-range values were clamped, missing ones filled in; jsonData has what is drawn). " +
      "To change it, call again with the whole document.",
    data,
    jsonData: data,
  };
}

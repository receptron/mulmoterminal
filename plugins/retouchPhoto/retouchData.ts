import { isRecord } from "../../common/isRecord";
import { ADJUSTMENT_SPECS, normalizeAdjustments, type Adjustments } from "./adjustments";
import { isGeometryShape, normalizeGeometry, type Geometry } from "./geometry";

export interface RetouchData {
  imagePath: string;
  adjustments: Adjustments;
  /** Partial on a card saved before a field existed; `shownGeometry` fills the rest. */
  geometry?: Partial<Geometry>;
  note?: string;
}

/** Exactly what the executor emits: every value present, finite and in its range. A card from history
 *  or the channel is untrusted JSON, and anything else is not one this tool produced. */
const isAdjustments = (value: unknown): value is Adjustments =>
  isRecord(value) &&
  ADJUSTMENT_SPECS.every((spec) => {
    const raw = value[spec.name];
    return typeof raw === "number" && Number.isFinite(raw) && raw >= spec.min && raw <= spec.max;
  });

export const isRetouchData = (value: unknown): value is RetouchData =>
  isRecord(value) &&
  typeof value.imagePath === "string" &&
  isAdjustments(value.adjustments) &&
  (value.geometry === undefined || isGeometryShape(value.geometry)) &&
  (value.note === undefined || typeof value.note === "string");

/** The values the card shows: the user's own, kept in viewState, win over the agent's. */
export function shownAdjustments(data: RetouchData, viewState: unknown): Adjustments {
  const saved = isRecord(viewState) ? viewState.adjustments : undefined;
  return saved === undefined ? data.adjustments : normalizeAdjustments(saved);
}

/** The geometry the card shows, by the same rule; a card without any is upright. */
export function shownGeometry(data: RetouchData, viewState: unknown): Geometry {
  const saved = isRecord(viewState) ? viewState.geometry : undefined;
  return normalizeGeometry(saved === undefined ? data.geometry : saved);
}

/** What the card types to the agent when the user hands the values back. */
export function handBackText(imagePath: string, adjustments: Adjustments, geometry: Geometry): string {
  return `I adjusted ${imagePath} by hand in retouchPhoto. Current values: ${JSON.stringify({ adjustments, geometry })}. Continue from these.`;
}

const RETOUCHED_SUFFIX = "-retouched.jpg";

/** The download name: the photo's own base name, so the save never reads as the original. */
export function retouchedFileName(imagePath: string): string {
  const base = imagePath.replace(/^.*[/\\]/, "");
  const stem = base.replace(/\.[^.]*$/, "");
  return `${stem || "photo"}${RETOUCHED_SUFFIX}`;
}

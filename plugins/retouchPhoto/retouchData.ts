import { isRecord } from "../../common/isRecord.js";
import { ADJUSTMENT_SPECS, normalizeAdjustments, type Adjustments } from "./adjustments.js";
import { isGeometryShape, normalizeGeometry, type Geometry } from "./geometry.js";
import { isFilterShape, normalizeFilter, type Filter } from "./filters.js";
import type { PhotoStats } from "./photoStats.js";
import { isMasksShape, normalizeMasks, type Mask } from "./masks.js";

export interface RetouchData {
  imagePath: string;
  /** Partial on a card saved before an adjustment existed; `shownAdjustments` fills the rest. */
  adjustments: Partial<Adjustments>;
  /** Partial on a card saved before a field existed; `shownGeometry` fills the rest. */
  geometry?: Partial<Geometry>;
  filter?: Filter;
  masks?: Mask[];
  note?: string;
}

/** Every value finite and in its range; one may be absent (a card saved before it existed reads it as neutral). */
const isAdjustmentsShape = (value: unknown): value is Partial<Adjustments> =>
  isRecord(value) &&
  ADJUSTMENT_SPECS.every((spec) => {
    const raw = value[spec.name];
    return raw === undefined || (typeof raw === "number" && Number.isFinite(raw) && raw >= spec.min && raw <= spec.max);
  });

export const isRetouchData = (value: unknown): value is RetouchData =>
  isRecord(value) &&
  typeof value.imagePath === "string" &&
  isAdjustmentsShape(value.adjustments) &&
  (value.geometry === undefined || isGeometryShape(value.geometry)) &&
  (value.filter === undefined || isFilterShape(value.filter)) &&
  (value.masks === undefined || isMasksShape(value.masks)) &&
  (value.note === undefined || typeof value.note === "string");

/** The values the card shows: the user's own, kept in viewState, win over the agent's. */
export function shownAdjustments(data: RetouchData, viewState: unknown): Adjustments {
  const saved = isRecord(viewState) ? viewState.adjustments : undefined;
  return normalizeAdjustments(saved === undefined ? data.adjustments : saved);
}

/** The geometry the card shows, by the same rule; a card without any is upright. */
export function shownGeometry(data: RetouchData, viewState: unknown): Geometry {
  const saved = isRecord(viewState) ? viewState.geometry : undefined;
  return normalizeGeometry(saved === undefined ? data.geometry : saved);
}

/** The filter the card shows: the user's choice when they made one (null is their "none"), else the agent's. */
export function shownFilter(data: RetouchData, viewState: unknown): Filter | null {
  return isRecord(viewState) && "filter" in viewState ? normalizeFilter(viewState.filter) : normalizeFilter(data.filter);
}

/** The masks the card shows: the user's own once they exist (from editing on the card), else the agent's. */
export function shownMasks(data: RetouchData, viewState: unknown): Mask[] {
  return normalizeMasks(isRecord(viewState) && "masks" in viewState ? viewState.masks : data.masks);
}

/** What the card types to the agent when the user hands the values back. */
export function handBackText(imagePath: string, adjustments: Adjustments, geometry: Geometry, filter: Filter | null, masks: readonly Mask[] = []): string {
  // The path is quoted as data, never spliced into the prose: a file name can hold a newline or text that reads as an instruction.
  return `I adjusted the photo at ${JSON.stringify(imagePath)} by hand in retouchPhoto. Current values: ${JSON.stringify({ adjustments, geometry, filter, masks })}. Continue from these.`;
}

const RETOUCHED_SUFFIX = "-retouched.jpg";

/** The download name: the photo's own base name, so the save never reads as the original. */
export function retouchedFileName(imagePath: string): string {
  const base = imagePath.replace(/^.*[/\\]/, "");
  const stem = base.replace(/\.[^.]*$/, "");
  return `${stem || "photo"}${RETOUCHED_SUFFIX}`;
}

/** What the Auto button types to the agent: the request, and what the card measured on the untouched photo. */
export function autoRequestText(imagePath: string, stats: PhotoStats): string {
  return (
    `Auto-adjust the photo at ${JSON.stringify(imagePath)} with retouchPhoto: look at the photo, choose a full set of values from neutral, and give the reason ` +
    `for each change in note. Measured on the untouched photo (levels 0-255): ${JSON.stringify(stats)}.`
  );
}

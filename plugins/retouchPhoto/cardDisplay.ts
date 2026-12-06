import { ADJUSTMENT_SPECS, NEUTRAL_ADJUSTMENTS, type AdjustmentGroup, type Adjustments } from "./adjustments";
import { GEOMETRY_SPECS, NEUTRAL_GEOMETRY, type Geometry, type GeometryName } from "./geometry";

/** A path cut where the card shows it in two weights: the folder, separator kept, and the file's own name. */
export interface PathParts {
  folder: string;
  name: string;
}

export function pathParts(filePath: string): PathParts {
  const cut = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\")) + 1;
  return { folder: filePath.slice(0, cut), name: filePath.slice(cut) };
}

/** How many of these sliders sit away from neutral: the count a group's heading shows. */
export function countChanged<Name extends string>(
  names: readonly Name[],
  values: Readonly<Record<Name, number>>,
  neutral: Readonly<Record<Name, number>>,
): number {
  return names.filter((name) => values[name] !== neutral[name]).length;
}

/** The count on a panel group's heading: its adjustment sliders, or the orientation sliders for "geometry". */
export function changedInGroup(group: AdjustmentGroup | "geometry", adjustments: Adjustments, geometry: Geometry): number {
  if (group === "geometry")
    return countChanged(
      GEOMETRY_SPECS.map((spec) => spec.name),
      geometry,
      NEUTRAL_GEOMETRY,
    );
  return countChanged(
    ADJUSTMENT_SPECS.filter((spec) => spec.group === group).map((spec) => spec.name),
    adjustments,
    NEUTRAL_ADJUSTMENTS,
  );
}

/** The keys that put a focused slider back to neutral; with a modifier held they stay the browser's or the app's. */
export const isResetKey = (press: Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">): boolean =>
  (press.key === "Delete" || press.key === "Backspace") && !press.altKey && !press.ctrlKey && !press.metaKey && !press.shiftKey;

/** A geometry slider's value as its row shows it: degrees to one decimal with a degree sign, the rest as plain numbers. */
export const formatGeometryValue = (name: GeometryName, shown: number): string =>
  GEOMETRY_SPECS.find((spec) => spec.name === name)?.unit === "degrees" ? `${shown.toFixed(1)}°` : String(shown);

import { ADJUSTMENT_SPECS, NEUTRAL_ADJUSTMENTS, type AdjustmentGroup, type Adjustments } from "./adjustments";
import { GEOMETRY_SPECS, NEUTRAL_GEOMETRY, type Geometry } from "./geometry";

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

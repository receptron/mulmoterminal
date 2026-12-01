import { isRecord } from "../../common/isRecord.js";
import { normalizeColour } from "./colour.js";
import { MAX_NAME_LENGTH, readLayer, type Layer } from "./layers.js";

// The whole document: a canvas size, a background, and the layers bottom first (the last is on top).

export const MAX_CANVAS_PX = 4096;
export const MAX_LAYERS = 50;
export const MAX_TITLE_LENGTH = 80;
export const DEFAULT_CANVAS_PX = 1080;

export interface Composition {
  title?: string;
  width: number;
  height: number;
  /** null is transparent: kept in a PNG, white in a JPEG. */
  background: string | null;
  layers: Layer[];
}

export interface CompositionRead {
  composition: Composition;
  /** What was dropped or cut, said to the agent so it can fix the call. */
  problems: string[];
}

const canvasSide = (raw: unknown): number =>
  typeof raw === "number" && Number.isFinite(raw) ? Math.min(MAX_CANVAS_PX, Math.max(1, Math.round(raw))) : DEFAULT_CANVAS_PX;

/** Repeated names get " 2", " 3"… so every layer can be addressed by name; the first keeps its own. */
export function uniqueNames(layers: readonly Layer[]): Layer[] {
  const taken = new Set<string>();
  return layers.map((layer) => {
    const name = Array.from({ length: layers.length + 1 }, (_unused, index) => index)
      .map((index) => (index === 0 ? layer.name : `${layer.name.slice(0, MAX_NAME_LENGTH - String(index + 1).length - 1)} ${index + 1}`))
      .find((candidate) => !taken.has(candidate));
    const unique = name ?? layer.name;
    taken.add(unique);
    return unique === layer.name ? layer : { ...layer, name: unique };
  });
}

function readLayers(raw: unknown, canvas: { width: number; height: number }): { layers: Layer[]; problems: string[] } {
  const listed = Array.isArray(raw) ? raw : [];
  const problems = listed.length > MAX_LAYERS ? [`only the first ${MAX_LAYERS} layers are kept`] : [];
  const reads = listed.slice(0, MAX_LAYERS).map((item, index) => ({ read: readLayer(item, canvas), index }));
  const layers = reads.flatMap(({ read }) => (read.ok ? [read.layer] : []));
  const dropped = reads.flatMap(({ read, index }) => (read.ok ? [] : [`layer ${index + 1} dropped: ${read.problem}`]));
  return { layers: uniqueNames(layers), problems: [...problems, ...dropped] };
}

/** Any input to a drawable document, and what had to be left out of it. */
export function readComposition(raw: unknown): CompositionRead {
  const source = isRecord(raw) ? raw : {};
  const width = canvasSide(source.width);
  const height = canvasSide(source.height);
  const title = typeof source.title === "string" ? source.title.trim().slice(0, MAX_TITLE_LENGTH) : "";
  const { layers, problems } = readLayers(source.layers, { width, height });
  const composition: Composition = {
    ...(title ? { title } : {}),
    width,
    height,
    background: normalizeColour(source.background),
    layers,
  };
  return { composition, problems };
}

/** A stored document as `readComposition` writes it: nothing to clamp, drop or rename. */
export function isComposition(value: unknown): value is Composition {
  if (!isRecord(value)) return false;
  const read = readComposition(value);
  return read.problems.length === 0 && JSON.stringify(read.composition) === JSON.stringify(value);
}

import { readComposition, type Composition } from "./composition.js";
import type { Layer } from "./layers.js";

// The card's edits to the document. Each result is read again through readComposition, so the card
// never holds a document the agent's call could not have produced: values clamped, names unique.

/** The document with `layers`, read again. */
export function withLayers(composition: Composition, layers: readonly unknown[]): Composition {
  return readComposition({ ...composition, layers }).composition;
}

/** The name `candidate` gets beside `others`: its own when free, else numbered. Only the edited layer is ever renumbered. */
function nameBeside(composition: Composition, others: readonly Layer[], candidate: { name?: unknown }): unknown {
  return withLayers(composition, [...others, candidate]).layers.at(-1)?.name ?? candidate.name;
}

/** The layer at `index` with `changes` laid over it (any field, read again). A new name taken by another layer is numbered. */
export function changeLayer(composition: Composition, index: number, changes: Record<string, unknown>): Composition {
  const layer = composition.layers[index];
  if (!layer) return composition;
  const others = composition.layers.filter((_layer, at) => at !== index);
  const changed = { ...layer, ...changes };
  const named = "name" in changes ? { ...changed, name: nameBeside(composition, others, changed) } : changed;
  return withLayers(
    composition,
    composition.layers.map((each, at) => (at === index ? named : each)),
  );
}

/** The layer at `from` moved to `to` in the bottom-first list; anything out of range leaves the document as it is. */
export function moveLayer(composition: Composition, from: number, to: number): Composition {
  const { layers } = composition;
  if (from === to || !layers[from] || to < 0 || to >= layers.length) return composition;
  const rest = layers.filter((_layer, at) => at !== from);
  return withLayers(composition, [...rest.slice(0, to), layers[from], ...rest.slice(to)]);
}

/** A copy of the layer at `index`, just above it, named apart from every layer. */
export function duplicateLayer(composition: Composition, index: number): Composition {
  const { layers } = composition;
  const layer = layers[index];
  if (!layer) return composition;
  const copy = { ...layer, name: nameBeside(composition, layers, layer) };
  return withLayers(composition, [...layers.slice(0, index + 1), copy, ...layers.slice(index + 1)]);
}

export function removeLayer(composition: Composition, index: number): Composition {
  return composition.layers[index]
    ? withLayers(
        composition,
        composition.layers.filter((_layer, at) => at !== index),
      )
    : composition;
}

/** Where the selection goes after a layer moves from `from` to `to`: it follows its own layer. */
export function selectionAfterMove(selected: number | null, from: number, to: number): number | null {
  if (selected === null) return null;
  if (selected === from) return to;
  if (from < selected && to >= selected) return selected - 1;
  if (from > selected && to <= selected) return selected + 1;
  return selected;
}

export const isLayerEditable = (layer: Layer | undefined): layer is Layer => layer !== undefined && !layer.locked;

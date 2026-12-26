import type { SVGAttributes } from "vue";

/** What the root `<svg>` of a logo no icon font carries has: 1em, so the caller sizes it with the same
 *  text-[..] it would give a Material Symbol. */
export const SVG_LOGO_FRAME: SVGAttributes = { class: "inline-block size-[1em] flex-none", fill: "currentColor", "aria-hidden": "true" };

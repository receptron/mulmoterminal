import type { RenderStatus } from "./renderStatus";

/** A finished render of the card's current edit whose captions are done: what the outputs and the caption fix are made from. */
export const isCaptionedRender = (render: RenderStatus | null, stale: boolean): boolean =>
  render?.state === "done" && render.captions.state === "done" && !stale;

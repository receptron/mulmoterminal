// A question's figure as an image (#4229). As an image and not as elements: the source is an agent's, and an image
// runs no script, follows no link and loads nothing, whatever the drawing holds.

export interface Figure {
  src: string;
  width: number;
  height: number;
}

// Labels as text, since an image draws no HTML. A font every machine has, since it loads none, and a label measured
// in another would be cut off. Last, so that it wins over what the source sets.
const AS_IMAGE = `%%{init: ${JSON.stringify({ theme: "default", htmlLabels: false, flowchart: { htmlLabels: false }, fontFamily: "sans-serif", themeVariables: { fontFamily: "sans-serif" } })}}%%`;

let drawn = 0;

/** The drawing's own size: Mermaid writes a width of 100%, which an image has no use for. */
export function svgSize(svg: string): { width: number; height: number } | null {
  const box = /\bviewBox="([^"]+)"/
    .exec(svg)?.[1]
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  const [, , width, height] = box ?? [];
  return width !== undefined && height !== undefined && width > 0 && height > 0 ? { width: Math.ceil(width), height: Math.ceil(height) } : null;
}

/** Null when it cannot be drawn. */
export async function drawFigure(source: string): Promise<Figure | null> {
  try {
    const { default: mermaid } = await import("mermaid");
    // The same as the Canvas's Markdown view, which shares this one Mermaid.
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict" });
    const text = `${source}\n${AS_IMAGE}`;
    if (!(await mermaid.parse(text, { suppressErrors: true }))) return null;
    drawn += 1;
    const { svg } = await mermaid.render(`asked-figure-${drawn}`, text);
    const size = svgSize(svg);
    return size && { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, ...size };
  } catch (err) {
    console.warn("[overview] a question's figure could not be drawn", err);
    return null;
  }
}

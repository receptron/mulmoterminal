import { vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { ToolResultComplete } from "gui-chat-protocol";
import { NEUTRAL_ADJUSTMENTS } from "../../../plugins/retouchPhoto/adjustments";
import { NEUTRAL_GEOMETRY } from "../../../plugins/retouchPhoto/geometry";
import { loadGrantedImage, paintPreview, previewPixels, thumbnailPixels } from "../../../plugins/retouchPhoto/canvasRender";
import View from "../../../plugins/retouchPhoto/View.vue";

// Shared by the card's specs. Each spec mocks "../../../plugins/retouchPhoto/canvasRender" itself (vi.mock is per file),
// and these helpers drive that mock.

export const PREVIEW_EDGE_PX = 2;
export const fakePixels = {
  width: PREVIEW_EDGE_PX,
  height: PREVIEW_EDGE_PX,
  data: new Uint8ClampedArray(PREVIEW_EDGE_PX * PREVIEW_EDGE_PX * 4),
  colorSpace: "srgb" as const,
};

export const agentAdjustments = { ...NEUTRAL_ADJUSTMENTS, exposure: 0.5, contrast: 10 };
export const agentGeometry = { ...NEUTRAL_GEOMETRY, straighten: 2 };

export function resultWith(viewState?: Record<string, unknown>): ToolResultComplete {
  return {
    toolName: "retouchPhoto",
    uuid: "u1",
    message: "",
    data: { imagePath: "/p/a.jpg", adjustments: agentAdjustments, geometry: agentGeometry },
    ...(viewState ? { viewState } : {}),
  };
}

export function mountCard(viewState?: Record<string, unknown>) {
  const sendTextMessage = vi.fn(() => true);
  const wrapper = mount(View, { props: { selectedResult: resultWith(viewState), sendTextMessage } });
  return { wrapper, sendTextMessage };
}

export const compare = (wrapper: ReturnType<typeof mountCard>["wrapper"]) => wrapper.get('[data-testid="retouch-compare"]');
/** Past the photo load, the watcher, and the animation frame it schedules. */
export async function settle(): Promise<void> {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await flushPromises();
}

/** The last paint of the main preview; the filter row paints its thumbnails with the same function. */
export const lastPaint = () => {
  const call = vi
    .mocked(paintPreview)
    .mock.calls.filter(([target]) => !target.hasAttribute("data-retouch-thumbnail"))
    .at(-1);
  return call ? [call[0], call[1], call[2].adjustments, call[3], call[4], call[2].filter, call[2].masks] : undefined;
};

/** Fresh mocks and an asynchronous animation frame, for a spec's beforeEach. */
export function resetCardMocks(): void {
  vi.mocked(loadGrantedImage).mockReset().mockResolvedValue(document.createElement("img"));
  vi.mocked(previewPixels).mockReset().mockReturnValue(fakePixels);
  vi.mocked(thumbnailPixels).mockReset().mockReturnValue(fakePixels);
  vi.mocked(paintPreview).mockReset();
  // Asynchronous like the browser's: the card records the frame id before the callback runs.
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => Number(setTimeout(() => callback(0), 0)));
}

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NEUTRAL_ADJUSTMENTS } from "../../../plugins/retouchPhoto/adjustments";
import { NEUTRAL_GEOMETRY } from "../../../plugins/retouchPhoto/geometry";
import { agentAdjustments, agentGeometry, mountCard, resetCardMocks, settle } from "./viewHarness";

vi.mock("../../../plugins/retouchPhoto/canvasRender", () => ({
  loadGrantedImage: vi.fn(),
  previewPixels: vi.fn(),
  thumbnailPixels: vi.fn(),
  paintPreview: vi.fn(),
  paintMaskOverlay: vi.fn(),
  saveFullResolution: vi.fn(),
}));

beforeEach(resetCardMocks);

type Card = ReturnType<typeof mountCard>["wrapper"];
const savedView = (wrapper: Card) => {
  const [update] = wrapper.emitted("updateResult")?.at(-1) ?? [];
  return update;
};
const label = (wrapper: Card, name: string) => wrapper.get(`label[for="retouch-${name}"]`);
const value = (wrapper: Card, name: string) => label(wrapper, name).element.nextElementSibling?.nextElementSibling;

describe("the retouchPhoto card's path row", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows the folder and the file's name apart, with the whole path as the tooltip", async () => {
    const { wrapper } = mountCard();
    await settle();
    const row = wrapper.get('[data-testid="retouch-path"]');
    expect(row.attributes("title")).toBe("/p/a.jpg");
    expect(row.get(".rp-folder").text()).toBe("/p/");
    expect(row.get(".rp-name").text()).toBe("a.jpg");
  });

  it("copies the whole path, and says so", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const { wrapper } = mountCard();
    await settle();
    const copy = wrapper.get('[data-testid="retouch-copy-path"]');
    expect(copy.text()).toContain("Copy the path");
    await copy.trigger("click");
    await settle();
    expect(writeText).toHaveBeenCalledWith("/p/a.jpg");
    expect(copy.text()).toContain("Path copied");
  });

  it("stays quiet on the card when the clipboard refuses", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.reject(new Error("denied")) } });
    const { wrapper } = mountCard();
    await settle();
    await wrapper.get('[data-testid="retouch-copy-path"]').trigger("click");
    await settle();
    expect(wrapper.get('[data-testid="retouch-copy-path"]').text()).toContain("Copy the path");
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});

describe("the retouchPhoto card's slider rows", () => {
  it("marks a changed value and counts the changed sliders on the group's heading", async () => {
    const { wrapper } = mountCard();
    await settle();
    expect(value(wrapper, "exposure")?.classList.contains("rp-changed")).toBe(true);
    expect(value(wrapper, "brilliance")?.classList.contains("rp-changed")).toBe(false);
    expect(wrapper.get('[data-testid="retouch-changed-light"]').text()).toContain("2 changed");
    expect(wrapper.find('[data-testid="retouch-changed-colour"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="retouch-changed-geometry"]').text()).toContain("1 changed");
  });

  it("puts one slider back to neutral on a double-click of its name, as one undo step", async () => {
    const { wrapper } = mountCard();
    await settle();
    await label(wrapper, "exposure").trigger("dblclick");
    expect(savedView(wrapper)).toMatchObject({ viewState: { adjustments: { ...agentAdjustments, exposure: NEUTRAL_ADJUSTMENTS.exposure } } });
    expect(wrapper.get('[data-testid="retouch-changed-light"]').text()).toContain("1 changed");
    await wrapper.get('[data-testid="retouch-undo"]').trigger("click");
    expect(savedView(wrapper)).toMatchObject({ viewState: { adjustments: agentAdjustments } });
  });

  it("does the same for a geometry slider", async () => {
    const { wrapper } = mountCard();
    await settle();
    await label(wrapper, "straighten").trigger("dblclick");
    expect(savedView(wrapper)).toMatchObject({ viewState: { geometry: { ...agentGeometry, straighten: NEUTRAL_GEOMETRY.straighten } } });
    expect(wrapper.find('[data-testid="retouch-changed-geometry"]').exists()).toBe(false);
  });

  it("puts a focused slider back on Delete or Backspace, so the keyboard can do it too", async () => {
    const { wrapper } = mountCard();
    await settle();
    await wrapper.get("#retouch-exposure").trigger("keydown", { key: "Delete" });
    expect(savedView(wrapper)).toMatchObject({ viewState: { adjustments: { exposure: NEUTRAL_ADJUSTMENTS.exposure, contrast: agentAdjustments.contrast } } });
    await wrapper.get("#retouch-straighten").trigger("keydown", { key: "Backspace" });
    expect(savedView(wrapper)).toMatchObject({ viewState: { geometry: { straighten: NEUTRAL_GEOMETRY.straighten } } });
    expect(wrapper.get("#retouch-exposure").attributes("aria-keyshortcuts")).toBe("Delete Backspace");
  });

  it("leaves Delete with a modifier, and other keys, alone", async () => {
    const { wrapper } = mountCard();
    await settle();
    await wrapper.get("#retouch-exposure").trigger("keydown", { key: "Delete", metaKey: true });
    await wrapper.get("#retouch-exposure").trigger("keydown", { key: "ArrowLeft" });
    expect(wrapper.emitted("updateResult")).toBeUndefined();
  });

  it("turns Sent back to Send, since the values the agent has are no longer these", async () => {
    const { wrapper } = mountCard();
    await settle();
    await wrapper.get('[data-testid="retouch-send"]').trigger("click");
    await label(wrapper, "exposure").trigger("dblclick");
    expect(wrapper.get('[data-testid="retouch-send"] .rp-word').text()).toBe("Send");
    await wrapper.get('[data-testid="retouch-send"]').trigger("click");
    await label(wrapper, "straighten").trigger("dblclick");
    expect(wrapper.get('[data-testid="retouch-send"] .rp-word').text()).toBe("Send");
  });

  it("levels a mirrored photo too: the stored angle goes to zero", async () => {
    const { wrapper } = mountCard({ geometry: { ...agentGeometry, straighten: 3, flipHorizontal: true } });
    await settle();
    expect(value(wrapper, "straighten")?.textContent).toBe("-3.0°");
    await label(wrapper, "straighten").trigger("dblclick");
    expect(savedView(wrapper)).toMatchObject({ viewState: { geometry: { straighten: 0, flipHorizontal: true } } });
    expect(value(wrapper, "straighten")?.textContent).toBe("0.0°");
  });

  it("records nothing for a slider already at neutral, or before the photo has loaded", async () => {
    const { wrapper } = mountCard();
    await label(wrapper, "exposure").trigger("dblclick");
    expect(wrapper.emitted("updateResult")).toBeUndefined();
    await settle();
    await label(wrapper, "brilliance").trigger("dblclick");
    expect(wrapper.emitted("updateResult")).toBeUndefined();
  });
});

describe("the retouchPhoto card's toolbar", () => {
  it("carries Auto and Send as words beside their icons", async () => {
    const { wrapper } = mountCard();
    await settle();
    expect(wrapper.get('[data-testid="retouch-auto"] .rp-word').text()).toBe("Auto");
    expect(wrapper.get('[data-testid="retouch-send"] .rp-word').text()).toBe("Send");
    await wrapper.get('[data-testid="retouch-send"]').trigger("click");
    expect(wrapper.get('[data-testid="retouch-send"] .rp-word').text()).toBe("Sent");
  });
});

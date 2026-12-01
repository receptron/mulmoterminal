import { describe, it, expect, vi } from "vitest";

vi.mock("../../../src/composables/grantedTab", () => ({ requestFileGrant: vi.fn() }));
const { requestFileGrant } = await import("../../../src/composables/grantedTab");
const { grantedVideoUrl } = await import("../../../plugins/editVideo/videoSource");

describe("grantedVideoUrl", () => {
  it("asks for a one-file grant and gives its URL", async () => {
    vi.mocked(requestFileGrant).mockResolvedValue({ ok: true, url: "/api/files/granted/t/talk.mp4" });
    await expect(grantedVideoUrl("/v/talk.mp4")).resolves.toBe("/api/files/granted/t/talk.mp4");
    expect(requestFileGrant).toHaveBeenCalledWith("/v/talk.mp4");
  });

  it("fails with the reason and the path when the grant is refused", async () => {
    vi.mocked(requestFileGrant).mockResolvedValue({ ok: false, reason: "missing" });
    await expect(grantedVideoUrl("/v/gone.mp4")).rejects.toThrow("file grant missing for /v/gone.mp4");
  });
});

// @vitest-environment node
// Which callers put a picture on disk: the generateImage tool does, a document's placeholders do not.
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";

const generateContent = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContent };
  },
}));

import { generateImage } from "../../../../server/backends/media/image-gen.js";
import { artifactsFileOps } from "../../../../server/backends/plugins/artifacts.js";
import { markdownHostApp } from "../../../../server/backends/plugins/markdown.js";

const PICTURE = Buffer.from("picture").toString("base64");
const DATA_URI = `data:image/png;base64,${PICTURE}`;
const PLACEHOLDER = "![a cat](__too_be_replaced_image_path__)";

const answerWith = (parts: unknown[]) => generateContent.mockResolvedValue({ candidates: [{ content: { parts } }] });
const answerWithPicture = () => answerWith([{ inlineData: { data: PICTURE, mimeType: "image/png" } }]);

const spyOnWrite = () => vi.spyOn(artifactsFileOps, "write").mockResolvedValue(undefined);
let write: ReturnType<typeof spyOnWrite>;

beforeEach(() => {
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  write = spyOnWrite();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  generateContent.mockReset();
});

describe("generateImage", () => {
  it("writes the picture once, names that file to the agent, and hands the card the picture", async () => {
    answerWithPicture();
    const result = await generateImage("a cat");
    expect(write).toHaveBeenCalledTimes(1);
    const [rel, content] = write.mock.calls[0] ?? [];
    expect(rel).toMatch(/^images\/\d{4}\/\d{2}\/[^/]+\.png$/);
    expect(Buffer.from(content ?? "").toString()).toBe("picture");
    expect(result.message).toBe(`Saved image to artifacts/${rel}\nGenerated an image for: a cat`);
    expect(result.data).toEqual({ imageData: DATA_URI, prompt: "a cat" });
  });

  it("keeps the card and tells the agent no path when the write is refused", async () => {
    answerWithPicture();
    const refused = "EACCES: permission denied, open '/Users/someone/ws/artifacts/images/2026/12/abc.png'";
    write.mockRejectedValue(Object.assign(new Error(refused), { code: "EACCES" }));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const result = await generateImage("a cat");
    expect(result.data).toEqual({ imageData: DATA_URI, prompt: "a cat" });
    expect(result.message).toBe("Generated an image for: a cat\nThe image is shown to the user but could not be saved to a file: permission denied");
    expect(logged).toHaveBeenCalledWith(expect.stringContaining(refused));
  });

  it("writes nothing when Gemini returns no picture", async () => {
    answerWith([{ text: "I cannot draw that." }]);
    expect(await generateImage("a cat")).toEqual({ message: "I cannot draw that." });
    expect(write).not.toHaveBeenCalled();
  });
});

describe("a document's image placeholders", () => {
  it("are filled with the picture itself, and no file is written", async () => {
    answerWithPicture();
    const { markdown } = await markdownHostApp.fillImages(PLACEHOLDER);
    expect(markdown).toContain(DATA_URI);
    expect(write).not.toHaveBeenCalled();
  });

  it("write no file either when Gemini fails", async () => {
    generateContent.mockRejectedValue(new Error("quota"));
    const { markdown } = await markdownHostApp.fillImages(PLACEHOLDER);
    expect(markdown).not.toContain("data:image");
    expect(write).not.toHaveBeenCalled();
  });
});

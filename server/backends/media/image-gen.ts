// Image-generation backend for the @mulmochat-plugin/generate-image plugin.
//
// The package is host-agnostic: its execute() calls `context.app.generateImage(prompt)`
// and returns whatever ToolResult that yields. The server plugin registry injects
// THIS function as `context.app.generateImage` (see plugins-registry.js), so the
// generateImage tool resolves to a real Gemini call here.
//
// We return the image as a base64 data URI in `data.imageData`; ui-image's ImageView
// binds that straight into `<img src>`, so the card needs no serving route. The tool ALSO
// saves the picture under artifacts/images and names that path in its message, because the
// message is all the agent is told. Mirrors MulmoClaude's server/utils/gemini.ts (same model
// + config) and the "Saved image to <path>" wording of its server/api/routes/image.ts.
//
// Deliberate divergence from MulmoClaude: its `data.imageData` is the saved path, ours stays
// the data URI. The card is also drawn on a remote host (`drawnAsIs` in src/plugins-registry.ts),
// which has the result and not this machine's files.
import { GoogleGenAI } from "@google/genai";
import { extractImageResult } from "./imageResult.js";
import { saveFailureReason, saveGeneratedImage } from "./generatedImageStore.js";
import { messageOf } from "../../errors.js";

// Mirrors MulmoClaude's default. This is a PREVIEW model Google schedules for
// retirement (~mid-2026); override with GEMINI_IMAGE_MODEL to pin a stable model
// (e.g. "gemini-2.5-flash-image") without a code change.
const DEFAULT_IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL || "gemini-3.1-flash-image-preview";
const DEFAULT_IMAGE_CONFIG = {
  responseModalities: ["TEXT", "IMAGE"],
  imageConfig: { aspectRatio: "16:9" },
};

// A stalled generateContent (network hiccup, model queue) would otherwise leave the tool
// call hanging forever. Cap it; the SDK's abortSignal frees our caller (it won't cancel
// server-side billing, but nothing here is waiting on that).
const IMAGE_TIMEOUT_MS = 120_000;

// genai 3 defaults to v1; the preview image model and imageConfig are only known to work on v1beta.
const GEMINI_API_VERSION = "v1beta";

let client: GoogleGenAI | null = null;
function getClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  if (!client) client = new GoogleGenAI({ apiKey, apiVersion: GEMINI_API_VERSION });
  return client;
}

export type GeneratedImage = { ok: true; base64: string; mimeType: string; text?: string | undefined } | { ok: false; message: string };

/** The picture alone, written nowhere. A document's image placeholders use this: they inline the
 *  bytes, and a file per placeholder would only fill the folder. */
export async function generateImageData(prompt: string): Promise<GeneratedImage> {
  const ai = getClient();
  if (!ai) {
    return { ok: false, message: "Image generation is unavailable on this server (set GEMINI_API_KEY)." };
  }
  let response;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), IMAGE_TIMEOUT_MS);
  try {
    response = await ai.models.generateContent({
      model: DEFAULT_IMAGE_MODEL,
      contents: [{ text: prompt }],
      config: { ...DEFAULT_IMAGE_CONFIG, abortSignal: controller.signal },
    });
  } catch (e) {
    const cause = e instanceof Error ? e.message : String(e);
    const reason = controller.signal.aborted ? `timed out after ${IMAGE_TIMEOUT_MS / 1000}s` : cause;
    return { ok: false, message: `Image generation failed: ${reason}` };
  } finally {
    clearTimeout(timer);
  }

  const parts = response?.candidates?.[0]?.content?.parts ?? [];
  const { imageData, mimeType, text } = extractImageResult(parts);

  if (!imageData) {
    return { ok: false, message: text || "Gemini returned no image (the prompt may have been filtered)." };
  }
  return { ok: true, base64: imageData, mimeType, text };
}

export const dataUriOf = (image: { base64: string; mimeType: string }): string => `data:${image.mimeType};base64,${image.base64}`;

/** What the agent is told. A failed save still returns the picture: the user asked for one and
 *  the card can draw it, so the message says only that there is no file. */
export function generatedImageMessage(prompt: string, text: string | undefined, saved: { path: string } | { error: string }): string {
  const caption = text || `Generated an image for: ${prompt}`;
  if ("path" in saved) return `Saved image to ${saved.path}\n${caption}`;
  return `${caption}\nThe image is shown to the user but could not be saved to a file: ${saved.error}`;
}

async function saveForAgent(image: { base64: string; mimeType: string }): Promise<{ path: string } | { error: string }> {
  try {
    return { path: await saveGeneratedImage(image.base64, image.mimeType) };
  } catch (error) {
    console.error(`[image-gen] saving the picture failed: ${messageOf(error)}`);
    return { error: saveFailureReason(error) };
  }
}

// gui-chat-protocol ToolContext.app.generateImage contract: (prompt) -> ToolResult.
export async function generateImage(prompt: string) {
  const image = await generateImageData(prompt);
  if (!image.ok) return { message: image.message };
  const saved = await saveForAgent(image);
  return {
    message: generatedImageMessage(prompt, image.text, saved),
    data: { imageData: dataUriOf(image), prompt },
  };
}

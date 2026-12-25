// @vitest-environment node
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { claudeTranscriptFile } from "../../../../server/session/session-home.js";

const ID = "11111111-2222-4333-8444-555555555555";
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "mt-conversation-"));
  vi.stubEnv("HOME", dir);
});

it("is claude's own transcript of that directory, once there is one", async () => {
  const { conversationOf } = await import("../../../../server/session/spawn/conversation-of.js");
  expect(await conversationOf("claude", ID, dir)).toBeNull();
  const file = claudeTranscriptFile(dir, ID);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, '{"type":"user"}\n');
  expect(await conversationOf("claude", ID, dir)).toBe(ID);
  expect(await conversationOf("codex", ID, dir)).toBeNull();
  expect(await conversationOf("copilot", ID, dir)).toBeNull();
});

it("is none when claude's was cleared and nothing came after it, nor a new one under an id that claude has on disk", async () => {
  const { conversationOf } = await import("../../../../server/session/spawn/conversation-of.js");
  const { markTranscriptCleared } = await import("../../../../server/session/transcript/cleared-transcripts.js");
  const file = claudeTranscriptFile(dir, ID);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, '{"type":"user"}\n');
  await markTranscriptCleared(ID, dir, undefined, dir);
  await expect(conversationOf("claude", ID, dir)).rejects.toThrow("was cleared");
});

// @vitest-environment node
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MULMORECAST_TOOLS } from "../../../../server/backends/media/editVideoRecast";
import { CLAUDE_CWD } from "../../../../server/config/env";
import { runExecutableCommand, shellQuoteFor } from "../../../../server/infra/process/shell-quote";

const dir = mkdtempSync(path.join(tmpdir(), "edit-video-recast-"));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("the transcribe command editVideo hands the agent", () => {
  const command = MULMORECAST_TOOLS.transcribeCommand("/v/my talk's.mp4");

  it("runs this install's mulmorecast CLI under this node, with the workspace's model", () => {
    const cli = /'([^']*cli\.js)'/u.exec(command)?.[1] ?? "";
    expect(existsSync(cli)).toBe(true);
    expect(command.startsWith(runExecutableCommand(process.execPath, process.platform))).toBe(true);
    expect(command.endsWith(`--model ${shellQuoteFor(process.platform)(path.join(CLAUDE_CWD, "models", "ggml-large-v3-turbo.bin"))}`)).toBe(true);
  });

  it.skipIf(process.platform === "win32")("quotes the video and writes the transcript beside it", () => {
    expect(command).toContain(" transcribe '/v/my talk'\\''s.mp4' '/v' --model ");
  });
});

describe("reading a transcript", () => {
  it("reads a mulmorecast transcript", async () => {
    const file = path.join(dir, "talk.transcript.json");
    writeFileSync(file, JSON.stringify({ language: "ja", segments: [{ start_s: 1, end_s: 2, text: "はい", words: [] }] }));
    expect((await MULMORECAST_TOOLS.readTranscript(file)).segments[0]?.text).toBe("はい");
  });

  it("refuses a file that is not one, naming why", async () => {
    const file = path.join(dir, "other.json");
    writeFileSync(file, JSON.stringify({ hello: 1 }));
    await expect(MULMORECAST_TOOLS.readTranscript(file)).rejects.toThrow();
    await expect(MULMORECAST_TOOLS.readTranscript(path.join(dir, "missing.json"))).rejects.toThrow("ENOENT");
  });
});

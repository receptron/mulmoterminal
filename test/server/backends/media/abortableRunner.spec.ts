// @vitest-environment node
import { describe, expect, it } from "vitest";
import { runUntil } from "../../../../server/backends/media/abortableRunner";

const node = process.execPath;

describe("runUntil", () => {
  it("answers the command's output", async () => {
    expect(await runUntil(new AbortController().signal)(node, ["-e", "process.stdout.write('done')"])).toBe("done");
  });

  it("sends the input to the command's stdin, as mulmorecast sends a prompt to claude", async () => {
    const echo =
      "let read = ''; process.stdin.on('data', (chunk) => (read += chunk)); process.stdin.on('end', () => process.stdout.write(read.toUpperCase()));";
    expect(await runUntil(new AbortController().signal)(node, ["-e", echo], "a long prompt")).toBe("A LONG PROMPT");
  });

  it("fails with what the command said on stderr", async () => {
    await expect(runUntil(new AbortController().signal)(node, ["-e", "process.stderr.write('no audio track'); process.exit(1)"])).rejects.toThrow(
      /failed: no audio track/,
    );
  });

  it("fails with what the command said on stdout when stderr is empty, as claude reports a usage limit", async () => {
    await expect(runUntil(new AbortController().signal)(node, ["-e", "process.stdout.write('limit reached'); process.exit(1)"])).rejects.toThrow(
      /failed: limit reached/,
    );
  });

  it("prefers stderr over stdout when both have something", async () => {
    const both = "process.stdout.write('progress'); process.stderr.write('no audio track'); process.exit(1)";
    await expect(runUntil(new AbortController().signal)(node, ["-e", both])).rejects.toThrow(/failed: no audio track$/);
  });

  it("stops the command when the signal aborts", async () => {
    const abort = new AbortController();
    const running = runUntil(abort.signal)(node, ["-e", "setTimeout(() => {}, 60000)"]);
    abort.abort();
    await expect(running).rejects.toThrow(/failed/);
  });
});

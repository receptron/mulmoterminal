// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { historyTextOf, terminalHistoryOf } from "../../../../server/session/pty/terminal-history";

describe("historyTextOf", () => {
  it("drops the padding of a line and the empty rows below the last, and keeps everything else", () => {
    expect(historyTextOf("$ ls   \n  a  b \n\n\tc\n   \n\n")).toBe("$ ls\n  a  b\n\n\tc");
    expect(["", "\n\n", "  \n "].map(historyTextOf)).toEqual(["", "", ""]);
  });
});

describe("terminalHistoryOf", () => {
  const read = (inTmux: boolean | undefined, captured: string | null) => {
    const captureTmux = vi.fn(async () => captured);
    return { captureTmux, answer: terminalHistoryOf("s1", { inTmux: () => inTmux, captureTmux }) };
  };

  it("reads tmux for a session it holds, whether or not this process is attached to it", async () => {
    expect(await read(true, "a \n").answer).toBe("a");
    expect(await read(undefined, "b\n").answer).toBe("b");
  });

  it("leaves a session without tmux to the browser, and does not ask tmux about it", async () => {
    const { captureTmux, answer } = read(false, "x");
    expect(await answer).toBeNull();
    expect(captureTmux).not.toHaveBeenCalled();
  });

  it("fails when tmux does not answer, rather than sending the reader to the one screen the browser has", async () => {
    await expect(read(true, null).answer).rejects.toThrow("tmux");
    await expect(read(undefined, null).answer).rejects.toThrow("tmux");
  });
});

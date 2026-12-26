// @vitest-environment node
import { describe, it, expect } from "vitest";
import { spawnCapture } from "../../../server/infra/process/spawnCapture.js";
import { psSingleQuoted } from "../../../server/files/ps-quote.js";
import { WINDOWS_POWERSHELL_SEGMENTS, windowsSystemTool } from "../../../server/infra/process/windows-powershell.js";
import { PS_UTF8_STDOUT } from "../../../server/files/win-powershell-utf8.js";

const EVERY_QUOTE = 'C:\\team\'s ‘a’ ‚b‛ "c" $d `e';

describe("psSingleQuoted", () => {
  it("doubles each character that PowerShell takes for a single quote, and nothing else", () => {
    expect(psSingleQuoted(EVERY_QUOTE)).toBe("'C:\\team''s ‘‘a’’ ‚‚b‛‛ \"c\" $d `e'");
  });

  it.runIf(process.platform === "win32")(
    "comes back from PowerShell as it was",
    () => {
      const shell = windowsSystemTool(...WINDOWS_POWERSHELL_SEGMENTS);
      const { stdout } = spawnCapture(shell, ["-NoProfile", "-Command", `${PS_UTF8_STDOUT}; ${psSingleQuoted(EVERY_QUOTE)}`], { timeoutMs: 50_000 });
      expect(stdout.trimEnd()).toBe(EVERY_QUOTE);
    },
    60_000,
  );
});

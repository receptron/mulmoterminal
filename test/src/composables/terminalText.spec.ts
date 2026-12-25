// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Terminal } from "@xterm/headless";
import { bufferText } from "../../../src/composables/terminalText";
import { seededRandom } from "../../helpers/seededRandom";

async function terminalShowing(output: string, cols: number): Promise<Terminal> {
  const term = new Terminal({ cols, rows: 4, scrollback: 500, allowProposedApi: true });
  await new Promise<void>((resolve) => term.write(output.replaceAll("\n", "\r\n"), resolve));
  return term;
}

describe("bufferText", () => {
  it("returns each row on its own, and a wrapped line as one when asked", async () => {
    const { active } = (await terminalShowing("abcd 界Z\n\nnext\n", 5)).buffer;
    expect(bufferText(active)).toBe("abcd \n界Z\n\nnext");
    expect(bufferText(active, { joinWrapped: true })).toBe("abcd 界Z\n\nnext");
  });

  it("is empty for a terminal nothing was written to", async () => {
    expect(bufferText((await terminalShowing("", 20)).buffer.active, { joinWrapped: true })).toBe("");
  });

  it("gives back what was printed, whatever the width", async () => {
    const seed = 782;
    const random = seededRandom(seed);
    for (let round = 0; round < 60; round += 1) {
      const line = () => `${Array.from({ length: random.below(40) }, () => random.pick(["a", "Z", " ", "界", "-"])).join("")}|`;
      const printed = Array.from({ length: 12 }, line).join("\n");
      const cols = 2 + random.below(30);
      expect(bufferText((await terminalShowing(printed, cols)).buffer.active, { joinWrapped: true }), `seed ${seed} round ${round} cols ${cols}`).toBe(printed);
    }
  });
});

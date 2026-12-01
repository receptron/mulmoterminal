import { describe, it, expect } from "vitest";
import { buildAnimateResult } from "../../../plugins/animateVector/execute";
import { isAnimationData } from "../../../plugins/animateVector/animationData";
import { animationIdentity } from "../../../plugins/animateVector/identity";
import { TOOL_DEFINITION } from "../../../plugins/animateVector/toolDefinition";

// The definition goes out with the tool list on every turn, so its size is held where a reviewer sees it grow.
const DEFINITION_BUDGET_CHARS = 5000;

describe("buildAnimateResult", () => {
  it("draws a card for any call and tells the agent what it animates", () => {
    const result = buildAnimateResult({
      title: "Intro",
      duration: 2,
      loop: false,
      note: " slide in ",
      objects: [{ kind: "rect", name: "box" }],
      tracks: [
        {
          name: "box",
          keyframes: [
            { t: 0, x: 0 },
            { t: 2, x: 100 },
          ],
        },
        { name: "ghost", keyframes: [{ t: 0, x: 0 }] },
      ],
    });
    expect(result.data).toEqual(result.jsonData);
    expect(result.data).toMatchObject({ title: "Intro", note: "slide in", duration: 2, loop: false });
    expect(isAnimationData(result.data)).toBe(true);
    expect(result.message).toBe(
      'Showing the animation "Intro", 2 s, view box 512 x 512, animated: box (2 keyframes). Not used: track 2 dropped: no object named "ghost".',
    );
    expect(animationIdentity(result)).toBe("Intro");
  });

  it.each([undefined, "dance", []])("draws a still, empty, looping animation for %j", (args) => {
    expect(buildAnimateResult(args).message).toBe("Showing the animation, 3 s, looping, view box 512 x 512, nothing animated.");
    expect(animationIdentity(buildAnimateResult(args))).toBeNull();
  });
});

describe("TOOL_DEFINITION", () => {
  it("stays small, since it is sent with the tool list every turn", () => {
    expect(JSON.stringify(TOOL_DEFINITION).length).toBeLessThan(DEFINITION_BUDGET_CHARS);
  });
});

// @vitest-environment node
// An agent only has what the served list offers (#4229).
import { expect, it } from "vitest";
import { HOST_TOOL_DEFINITIONS } from "../../../../server/infra/tools/host-tools.js";

const text = expect.objectContaining({ type: "string" });

it("serves askUser with every field its route reads, and insists on those that the route does", () => {
  const served = HOST_TOOL_DEFINITIONS.find((tool) => tool.name === "askUser");
  expect(served?.parameters).toEqual({
    type: "object",
    properties: {
      decision: text,
      background: text,
      options: expect.objectContaining({
        type: "array",
        items: { type: "object", properties: { label: text, consequence: text }, required: ["label", "consequence"] },
      }),
      recommended: text,
      reason: text,
      figure: expect.objectContaining({ type: "object", properties: { mermaid: text, caption: text }, required: ["mermaid", "caption"] }),
    },
    required: ["decision", "background", "options", "recommended", "reason"],
  });
});

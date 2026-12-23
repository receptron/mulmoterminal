// @vitest-environment node
// An agent only has what the served list offers (#4229).
import { expect, it } from "vitest";
import { HOST_TOOL_DEFINITIONS } from "../../../../server/infra/tools/host-tools.js";
import { offeredTools } from "../../../../server/mcp/tool-gate.js";

const served = offeredTools(false, HOST_TOOL_DEFINITIONS, { name: "worker", description: "", inputSchema: {} }, "render").find(
  ({ name }) => name === "askUser",
);
const text = expect.objectContaining({ type: "string" });

it("serves askUser with every field its route reads, and insists on those that the route does", () => {
  expect(served?.inputSchema).toEqual({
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

it("tells the agent when not to ask, and to end its turn once it has", () => {
  [
    "really the user's",
    "Do NOT use it for what you can decide yourself",
    "what the code, the docs or the issue already answers",
    "a permission to run a command",
    "finish your turn",
  ].forEach((rule) => expect(served?.description).toContain(rule));
});

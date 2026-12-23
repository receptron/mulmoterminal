// @vitest-environment node
// An agent only has what the served list offers (#4229).
import { expect, it } from "vitest";
import { HOST_TOOL_DEFINITIONS } from "../../../../server/infra/tools/host-tools.js";

it("serves askUser, with every field its route insists on", () => {
  const served = HOST_TOOL_DEFINITIONS.find((tool) => tool.name === "askUser");
  expect(served?.parameters).toMatchObject({ required: expect.arrayContaining(["decision", "background", "options", "recommended", "reason"]) });
});

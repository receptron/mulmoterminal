// @vitest-environment node
// What an agent is told spawnBackgroundChat takes. The route reads `notify` and `reveal` (#4046),
// but an agent only sends what the served tool definition offers, so both have to be listed there:
// optional booleans, since leaving either out keeps today's behaviour.
import { describe, it, expect } from "vitest";
import { HOST_TOOL_DEFINITIONS } from "../../../../server/infra/tools/host-tools.js";
import { isRecord } from "../../../../common/isRecord.js";

const spawnTool = HOST_TOOL_DEFINITIONS.find((tool) => tool.name === "spawnBackgroundChat");
const parameters: unknown = spawnTool?.parameters;
const properties = isRecord(parameters) && isRecord(parameters.properties) ? parameters.properties : {};
const required = isRecord(parameters) && Array.isArray(parameters.required) ? parameters.required : [];

describe("the served spawnBackgroundChat tool", () => {
  it.each(["notify", "reveal"])("offers %s as an optional boolean", (name) => {
    const property = properties[name];
    expect(isRecord(property) && property.type).toBe("boolean");
    expect(required).not.toContain(name);
  });
});

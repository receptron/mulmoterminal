// @vitest-environment node
// An installed plugin's tool is never pre-approved: not on the workspace's every-tool list, not on a
// group's. The test runner loads no installed plugin, so a shipped tool stands in for one by being
// marked installed — what is pinned is that the approval lists ask servedToolGroup, not the name.
import { describe, it, expect, afterEach } from "vitest";
import { allowedToolNames } from "../../../../server/infra/tools/plugins-registry";
import { setInstalledToolNames } from "../../../../server/infra/tools/servedToolGroup";

describe("installed tools and pre-approval", () => {
  afterEach(() => setInstalledToolNames([]));

  it("leaves an installed tool off the every-tool approval list", () => {
    expect(allowedToolNames()).toContain("mcp__mt__presentChart");
    setInstalledToolNames(["presentChart"]);
    expect(allowedToolNames()).not.toContain("mcp__mt__presentChart");
  });

  it("approves nothing on the plugins group's own server", () => {
    setInstalledToolNames(["presentChart"]);
    expect(allowedToolNames("plugins")).toEqual([]);
  });
});

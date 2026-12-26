// @vitest-environment node
import { describe, it, expect } from "vitest";
import path from "node:path";
import { artifactsRoot, initArtifactsBackend } from "../../../server/backends/plugins/artifacts.js";
import { withAbsolutePath } from "../../../server/infra/tools/shapescript-exported-file.js";
import { makeTempDir } from "../../support/tempDir";

// `$&` is special in a replacement string, so a workspace named so tells a plain replace from ours.
initArtifactsBackend({ workspace: path.join(makeTempDir("mt-exported-"), "a$&b") });

describe("withAbsolutePath", () => {
  it("answers the absolute path, in the message too, and keeps the rest of the message", () => {
    const filePath = "artifacts/shapes/box-1.stl";
    const absolute = path.join(artifactsRoot(), "shapes", "box-1.stl");
    expect(withAbsolutePath({ filePath, message: `Saved ${filePath}.\n2 warnings` })).toEqual({
      filePath: absolute,
      message: `Saved ${absolute}.\n2 warnings`,
    });
  });

  it("leaves a message that does not name the file as it is", () => {
    expect(withAbsolutePath({ filePath: "artifacts/shapes/box.usdz", message: "Done" }).message).toBe("Done");
  });
});

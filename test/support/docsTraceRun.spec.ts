// @vitest-environment node
import { describe, expect, it } from "vitest";
import { runsDocsReadTrace } from "./docsTraceRun";

describe("runsDocsReadTrace", () => {
  it("runs on a Linux CI run", () => expect(runsDocsReadTrace("linux", { CI: "true" })).toBe(true));
  it.each(["win32", "darwin"])("does not run on a %s CI run", (platform) => expect(runsDocsReadTrace(platform, { CI: "true" })).toBe(false));
  it.each([{}, { CI: "false" }, { CI: "1" }, { CI: "" }, { CI: undefined }])("does not run on Linux outside CI (%o)", (env) =>
    expect(runsDocsReadTrace("linux", env)).toBe(false),
  );
});

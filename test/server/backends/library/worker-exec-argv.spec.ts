// @vitest-environment node
// A worker runs its compiled `.js` as it is; from source the `.js` is absent and tsx has to load it.
import { describe, it, expect } from "vitest";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { workerExecArgv } from "../../../../server/backends/library/library-client.js";

// Through path.resolve, so the URL is absolute on Windows too.
const ENTRY = pathToFileURL(path.resolve("/pkg/build/server/backends/library/library-worker.js"));
const present = (): boolean => true;
const absent = (): boolean => false;

describe("workerExecArgv", () => {
  it("passes the parent's flags unchanged when the compiled worker exists", () => {
    expect(workerExecArgv(ENTRY, ["--max-old-space-size=512"], present)).toEqual(["--max-old-space-size=512"]);
  });

  it("does not add tsx to a compiled worker, even when the parent has none", () => {
    expect(workerExecArgv(ENTRY, [], present)).toEqual([]);
  });

  it("adds tsx when the worker is still TypeScript and the parent was not started with it", () => {
    expect(workerExecArgv(ENTRY, ["--inspect"], absent)).toEqual(["--inspect", "--import", "tsx"]);
  });

  it("keeps the parent's tsx rather than adding a second one", () => {
    expect(workerExecArgv(ENTRY, ["--import", "tsx"], absent)).toEqual(["--import", "tsx"]);
  });

  it("asks about the worker's own file", () => {
    const asked: string[] = [];
    workerExecArgv(ENTRY, [], (file) => (asked.push(file), true));
    expect(asked).toEqual([fileURLToPath(ENTRY)]);
  });
});

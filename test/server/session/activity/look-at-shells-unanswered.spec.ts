// @vitest-environment node
//
// A machine that cannot say what the shells are doing: Windows, or a command that failed.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { listeningPids, standardOutputs } from "../../../../server/infra/process/open-files.js";
import { listProcessRows } from "../../../../server/infra/process/process-list.js";
import { lookAtShells } from "../../../../server/session/activity/look-at-shells.js";

vi.mock("../../../../server/infra/process/open-files.js", () => ({ standardOutputs: vi.fn(), listeningPids: vi.fn() }));
vi.mock("../../../../server/infra/process/process-list.js", () => ({ listProcessRows: vi.fn() }));

const probes = [vi.mocked(standardOutputs), vi.mocked(listeningPids), vi.mocked(listProcessRows)] as const;
const onPlatform = (name: NodeJS.Platform) => vi.spyOn(process, "platform", "get").mockReturnValue(name);

beforeEach(() => {
  vi.mocked(standardOutputs).mockResolvedValue([{ pid: 1, name: "/t/tasks/a.output" }]);
  vi.mocked(listeningPids).mockResolvedValue(new Set([1]));
  vi.mocked(listProcessRows).mockResolvedValue([]);
});
afterEach(() => {
  vi.restoreAllMocks();
  probes.forEach((probe) => probe.mockReset());
});

it("cannot tell any shell on Windows, and starts nothing to find out", async () => {
  onPlatform("win32");
  expect(await lookAtShells(["a", "b"])).toEqual({ servers: 0, work: 0, unknown: 2 });
  probes.forEach((probe) => expect(probe).not.toHaveBeenCalled());
});

it("cannot tell any shell when one of the three listings failed", async () => {
  onPlatform("darwin");
  expect(await lookAtShells(["a"])).toEqual({ servers: 1, work: 0, unknown: 0 });
  for (const probe of probes) {
    probe.mockResolvedValueOnce(null);
    expect(await lookAtShells(["a"])).toEqual({ servers: 0, work: 0, unknown: 1 });
  }
});

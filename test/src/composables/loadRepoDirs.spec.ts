import { describe, it, expect, vi } from "vitest";
import { useIssueStart } from "../../../src/composables/useIssueStart";

const answer = (dir: string): Response =>
  new Response(JSON.stringify({ repos: [{ repo: "o/r", dirs: [{ path: dir, label: "r", orderPriority: null }], primary: dir }] }));

describe("loadRepoDirs", () => {
  it("keeps the newest read's clones when an older read answers after it", async () => {
    const waiting: ((response: Response) => void)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>((resolve) => waiting.push(resolve))),
    );
    const { loadRepoDirs, clonesFor, repoDirsReading } = useIssueStart();
    const older = loadRepoDirs();
    const newer = loadRepoDirs();
    expect(repoDirsReading.value).toBe(true);
    waiting[1]?.(answer("/w/new"));
    await newer;
    expect(repoDirsReading.value).toBe(false);
    waiting[0]?.(answer("/w/old"));
    await older;
    expect(clonesFor("o/r")?.primary).toBe("/w/new");
    expect(repoDirsReading.value).toBe(false);
  });

  it("stays reading until the newest read answers, when the older one answers first", async () => {
    const waiting: ((response: Response) => void)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>((resolve) => waiting.push(resolve))),
    );
    const { loadRepoDirs, clonesFor, repoDirsReading } = useIssueStart();
    const older = loadRepoDirs();
    const newer = loadRepoDirs();
    waiting[0]?.(answer("/w/old"));
    await older;
    expect(repoDirsReading.value).toBe(true);
    waiting[1]?.(answer("/w/new"));
    await newer;
    expect(repoDirsReading.value).toBe(false);
    expect(clonesFor("o/r")?.primary).toBe("/w/new");
  });

  it("keeps the clones it had when the server answers with an error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer("/w/kept")),
    );
    const { loadRepoDirs, clonesFor, repoDirsReading } = useIssueStart();
    await loadRepoDirs();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 500 })),
    );
    await loadRepoDirs();
    expect(clonesFor("o/r")?.primary).toBe("/w/kept");
    expect(repoDirsReading.value).toBe(false);
  });
});

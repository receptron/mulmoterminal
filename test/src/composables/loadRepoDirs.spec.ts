import { describe, it, expect, vi } from "vitest";
import { useIssueStart } from "../../../src/composables/useIssueStart";

const answer = (dir: string): Response =>
  new Response(JSON.stringify({ repos: [{ repo: "o/r", dirs: [{ path: dir, label: "r", orderPriority: null }], primary: dir }] }));

describe("loadRepoDirs", () => {
  it("keeps the newest read's clones when an older read answers after it, and reads as settled only then", async () => {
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
});

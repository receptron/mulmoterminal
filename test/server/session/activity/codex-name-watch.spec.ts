// @vitest-environment node
import { describe, it, expect } from "vitest";
import type { SessionNameEvent } from "../../../../common/sessionNameChannel";
import { createCodexNameCheck } from "../../../../server/session/activity/codex-name-watch";

function fixture(initial: Record<string, string | null | undefined>) {
  const names = new Map(Object.entries(initial));
  const told: SessionNameEvent[] = [];
  const check = createCodexNameCheck({
    runningIds: () => [...names.keys()],
    nameOf: async (id) => names.get(id),
    publish: (event) => void told.push(event),
  });
  /** What one pass tells. */
  const pass = async (): Promise<SessionNameEvent[]> => {
    told.length = 0;
    await check();
    return [...told];
  };
  return { names, pass };
}

describe("createCodexNameCheck", () => {
  it("tells a name once, and again only when it changes", async () => {
    const { names, pass } = fixture({ a: "first", b: null });
    expect(await pass()).toEqual([{ sessionId: "a", name: "first" }]);
    expect(await pass()).toEqual([]);
    names.set("a", "second").set("b", "named later");
    expect(await pass()).toEqual([
      { sessionId: "a", name: "second" },
      { sessionId: "b", name: "named later" },
    ]);
  });

  it("tells a removed name as null", async () => {
    const { names, pass } = fixture({ a: "first" });
    await pass();
    names.set("a", null);
    expect(await pass()).toEqual([{ sessionId: "a", name: null }]);
    expect(await pass()).toEqual([]);
  });

  it("takes an unreadable index for no news, not for a removed name", async () => {
    const { names, pass } = fixture({ a: "first" });
    await pass();
    names.set("a", undefined);
    expect(await pass()).toEqual([]);
    names.set("a", "first");
    expect(await pass()).toEqual([]);
  });

  it("forgets a session that ended, so the same id is told anew", async () => {
    const { names, pass } = fixture({ a: "first" });
    await pass();
    names.delete("a");
    expect(await pass()).toEqual([]);
    names.set("a", "first");
    expect(await pass()).toEqual([{ sessionId: "a", name: "first" }]);
  });
});

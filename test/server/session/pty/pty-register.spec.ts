// @vitest-environment node
//
// Every spawner registers its pty through registerPty, which is what lets the board hear that a
// terminal opened anywhere (#3363).
import { describe, it, expect, afterEach, vi } from "vitest";
import type { PtyEntry } from "../../../../server/session/types.js";
import { fakePtyEntry } from "../../../helpers/fakePtyEntry.js";

// Only the pty table: the real registry hydrates its logs from the user's home on import.
vi.mock("../../../../server/session/registry.js", () => ({ ptys: new Map() }));

const reopened = vi.hoisted(() => ({ ids: [] as string[] }));
vi.mock("../../../../server/session/closed-sessions.js", () => ({ forgetSessionClosed: (id: string) => reopened.ids.push(id) }));

const { registerPty, onPtyRegistered, onSessionOpenedAnew } = await import("../../../../server/session/pty/pty-register.js");
const { ptys } = await import("../../../../server/session/registry.js");

const entry = (cwd: string): PtyEntry => fakePtyEntry({ cwd });

afterEach(() => {
  onPtyRegistered(null);
  onSessionOpenedAnew(null);
  ptys.clear();
});

describe("registerPty", () => {
  it("records the entry and tells the listener, after the entry is in the table", () => {
    const heard: { sessionId: string; cwd: string; inTable: boolean }[] = [];
    onPtyRegistered((sessionId, registered) => heard.push({ sessionId, cwd: registered.cwd, inTable: ptys.get(sessionId) === registered }));
    const first = entry("/w/a");
    registerPty("s1", first);
    registerPty("s2", entry("/w/b"));
    expect(ptys.get("s1")).toBe(first);
    expect(heard).toEqual([
      { sessionId: "s1", cwd: "/w/a", inTable: true },
      { sessionId: "s2", cwd: "/w/b", inTable: true },
    ]);
  });

  it("takes back a remembered close of the session, whoever opened it again (#4216)", () => {
    reopened.ids.length = 0;
    registerPty("s1", entry("/w/a"));
    expect(reopened.ids).toEqual(["s1"]);
  });

  it("still records the entry with no listener set", () => {
    registerPty("s1", entry("/w/a"));
    expect(ptys.has("s1")).toBe(true);
  });

  it("tells of a session whose program was started now, and not of one it attached to", () => {
    const anew: string[] = [];
    onSessionOpenedAnew((sessionId) => anew.push(sessionId));
    registerPty("s1", { ...entry("/w/a"), reattached: true });
    registerPty("s2", { ...entry("/w/b"), reattached: false });
    registerPty("s3", { ...entry("/w/c"), reattached: false, mayHaveAttached: true });
    expect(anew).toEqual(["s2"]);
  });

  it("stops telling a listener once it is cleared", () => {
    const heard: string[] = [];
    onPtyRegistered((sessionId) => heard.push(sessionId));
    onPtyRegistered(null);
    registerPty("s1", entry("/w/a"));
    expect(heard).toEqual([]);
  });

  it("keeps the entry and does not throw when the listener throws", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    onPtyRegistered(() => {
      throw new Error("publish failed");
    });
    expect(() => registerPty("s1", entry("/w/a"))).not.toThrow();
    expect(ptys.has("s1")).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("publish failed"));
    warn.mockRestore();
  });
});

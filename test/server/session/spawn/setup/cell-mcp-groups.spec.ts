// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const ID = "11111111-2222-4333-8444-555555555555";
const bound = new Set<string>();
const cwds = new Map<string, string>();
const asked: string[] = [];
let registered: string[] = ["render"];
let failRead = false;

vi.mock("../../../../../server/session/accounts/account-sessions.js", () => ({
  boundAccount: (_agent: string, id: string) => (bound.has(id) ? { sessionId: id, agent: "claude", accountId: "work", home: "/h" } : undefined),
}));
vi.mock("../../../../../server/session/registry.js", () => ({ devTerminalCwdsHydrated: Promise.resolve(), sessionCwd: (id: string) => cwds.get(id) }));
vi.mock("../../../../../server/infra/process/gui-mcp-registration.js", () => ({
  registeredGuiMcpGroups: async (cwd: string) => {
    asked.push(cwd);
    if (failRead) throw new Error("unreadable");
    return registered;
  },
}));

const { claudeCellMcpGroups, codexCellMcpGroups } = await import("../../../../../server/session/spawn/setup/cell-mcp-groups.js");

beforeEach(() => {
  bound.clear();
  cwds.clear();
  asked.length = 0;
  registered = ["render"];
  failRead = false;
});

describe("claudeCellMcpGroups", () => {
  it("hands a project cell on an account its directory's groups plus render", async () => {
    bound.add(ID);
    registered = ["data"];
    expect(await claudeCellMcpGroups(ID, "/p", false, false)).toEqual({ groups: ["render", "data"], alwaysOnOnly: ["render"] });
  });

  it("reads the SESSION's own directory over the request's", async () => {
    bound.add(ID);
    cwds.set(ID, "/session/dir");
    await claudeCellMcpGroups(ID, "/request/dir", false, false);
    expect(asked).toEqual(["/session/dir"]);
  });

  it("hands a default-login cell render only, and only when the directory has not registered it", async () => {
    const renderOnly = { groups: ["render"], alwaysOnOnly: ["render"] };
    registered = [];
    expect(await claudeCellMcpGroups(ID, "/p", false, false)).toEqual(renderOnly);
    registered = ["data"];
    expect(await claudeCellMcpGroups(ID, "/p", false, false)).toEqual(renderOnly);
    registered = ["render", "data"];
    expect(await claudeCellMcpGroups(ID, "/p", false, false)).toEqual({ groups: [], alwaysOnOnly: [] });
  });

  it("hands render when the registration cannot be read", async () => {
    failRead = true;
    expect(await claudeCellMcpGroups(ID, "/p", false, false)).toEqual({ groups: ["render"], alwaysOnOnly: ["render"] });
  });

  it("hands nothing, and reads nothing, to a full-GUI cell or a live reattach", async () => {
    bound.add(ID);
    expect(await claudeCellMcpGroups(ID, "/p", true, false)).toEqual({ groups: [], alwaysOnOnly: [] });
    expect(await claudeCellMcpGroups(ID, "/p", false, true)).toEqual({ groups: [], alwaysOnOnly: [] });
    expect(asked).toEqual([]);
  });
});

describe("codexCellMcpGroups", () => {
  it("hands the directory's groups plus render, read from the directory it is given", async () => {
    registered = ["external"];
    expect(await codexCellMcpGroups("/p", false, false)).toEqual({ groups: ["render", "external"], alwaysOnOnly: ["render"] });
    expect(asked).toEqual(["/p"]);
  });

  it("hands render when the registration cannot be read", async () => {
    failRead = true;
    expect(await codexCellMcpGroups("/p", false, false)).toEqual({ groups: ["render"], alwaysOnOnly: ["render"] });
  });

  it("hands nothing, and reads nothing, to a full-GUI cell or a live reattach", async () => {
    expect(await codexCellMcpGroups("/p", true, false)).toEqual({ groups: [], alwaysOnOnly: [] });
    expect(await codexCellMcpGroups("/p", false, true)).toEqual({ groups: [], alwaysOnOnly: [] });
    expect(asked).toEqual([]);
  });
});

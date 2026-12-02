import { describe, expect, it } from "vitest";
import {
  agoIn,
  enterOffice,
  officeShownUid,
  newOfficeChat,
  officeCellUid,
  officeChats,
  officeHasRoom,
  openOfficeChat,
  type OfficeChat,
} from "../../../src/components/officeCell";
import { MAX_TERMINALS, type Cell, type GridState } from "../../../src/components/gridTabs";

const WORKSPACE = "/home/me/mulmoclaude";
const claude = (uid: number, cwd: string, extra: Partial<Omit<Cell, "id">> = {}): Cell => ({ uid, id: `test-cell-${uid}`, session: `s${uid}`, cwd, ...extra });

describe("officeCellUid", () => {
  it("finds the workspace's Claude cell", () => {
    expect(officeCellUid([claude(1, "/repo"), claude(2, WORKSPACE)], WORKSPACE)).toBe(2);
  });

  it("takes the first one in grid order, so the choice does not move between reloads", () => {
    expect(officeCellUid([claude(4, WORKSPACE), claude(2, WORKSPACE)], WORKSPACE)).toBe(4);
  });

  it("answers null when the grid holds none, so one is started", () => {
    expect(officeCellUid([claude(1, "/repo")], WORKSPACE)).toBeNull();
    expect(officeCellUid([], WORKSPACE)).toBeNull();
  });

  it("counts a cell still starting: it has no session yet but is the same cell", () => {
    expect(officeCellUid([{ uid: 3, id: "test-cell-3", session: null, cwd: WORKSPACE, autoStart: true }], WORKSPACE)).toBe(3);
  });

  // The chat is offered for Claude on this machine only (chatStop.ts): any of these would show a
  // terminal where office mode promises a chat.
  it.each<[string, Partial<Cell>]>([
    ["another agent", { agent: "codex" }],
    ["a custom agent", { customAgent: "ollama" }],
    ["a remote cell", { remoteHost: "studio" }],
    ["a command cell", { command: { source: "script", index: 0, label: "build", cwd: WORKSPACE } }],
    ["a launcher cell", { launcher: { shell: true, label: "Shell" } }],
  ])("skips %s in the workspace", (_name, extra) => {
    expect(officeCellUid([claude(1, WORKSPACE, extra)], WORKSPACE)).toBeNull();
  });

  it("skips the empty launch tile a fresh grid keeps", () => {
    expect(officeCellUid([{ uid: 1, id: "test-cell-1", session: null, cwd: WORKSPACE }], WORKSPACE)).toBeNull();
  });
});

const grid = (cells: Cell[], extra: Partial<GridState> = {}): GridState => ({
  cells,
  nextUid: Math.max(0, ...cells.map((cell) => cell.uid)) + 1,
  page: 0,
  expanded: null,
  sortMode: "manual",
  ...extra,
});

describe("enterOffice", () => {
  it("enlarges the workspace's Claude cell the grid already holds, starting nothing", () => {
    const state = grid([claude(1, "/repo"), claude(2, WORKSPACE)]);
    const next = enterOffice(state, WORKSPACE);
    expect(next.expanded).toBe(2);
    expect(next.cells).toEqual(state.cells);
  });

  it("takes the zoom from whichever cell had it", () => {
    expect(enterOffice(grid([claude(1, "/repo"), claude(2, WORKSPACE)], { expanded: 1 }), WORKSPACE).expanded).toBe(2);
  });

  it("hands the state back untouched when that cell is already the enlarged one", () => {
    const state = grid([claude(2, WORKSPACE)], { expanded: 2 });
    expect(enterOffice(state, WORKSPACE)).toBe(state);
  });

  it("starts a Claude cell in the workspace when there is none, and enlarges it", () => {
    const next = enterOffice(grid([claude(1, "/repo")]), WORKSPACE);
    expect(next.cells).toHaveLength(2);
    expect(next.cells[1]).toEqual({ uid: 2, id: expect.any(String), session: null, cwd: WORKSPACE, autoStart: true });
    expect(next.expanded).toBe(2);
    expect(next.nextUid).toBe(3);
  });

  // A fresh grid holds one empty launch tile. Left in place it sits behind the chat for good.
  it("drops the empty launch tile of a fresh grid", () => {
    const next = enterOffice(grid([{ uid: 0, id: "test-cell-0", session: null, cwd: null }]), WORKSPACE);
    expect(next.cells.map((cell) => cell.uid)).toEqual([1]);
    expect(next.expanded).toBe(1);
  });

  it("leaves a full grid as it is when nothing is enlarged: nothing can be started", () => {
    const full = grid(Array.from({ length: MAX_TERMINALS }, (_unused, index) => claude(index, "/repo")));
    expect(enterOffice(full, WORKSPACE)).toBe(full);
  });

  // The grid's enlarged cell is a terminal, and the office promised a chat.
  it("enlarges nothing in a full grid that has no conversation", () => {
    const full = grid(
      Array.from({ length: MAX_TERMINALS }, (_unused, index) => claude(index, "/repo")),
      { expanded: 4 },
    );
    expect(enterOffice(full, WORKSPACE).expanded).toBeNull();
  });

  it("comes back to the conversation it showed last", () => {
    const state = grid([claude(1, WORKSPACE), claude(2, WORKSPACE)]);
    expect(enterOffice(state, WORKSPACE, () => false, 2).expanded).toBe(2);
  });

  it("falls back to the first conversation when the last one shown is no longer one", () => {
    const state = grid([claude(1, "/repo"), claude(2, WORKSPACE)]);
    expect(enterOffice(state, WORKSPACE, () => false, 1).expanded).toBe(2);
    expect(enterOffice(state, WORKSPACE, () => false, 9).expanded).toBe(2);
  });
});

describe("officeShownUid", () => {
  it("is the enlarged cell when that is a conversation of the workspace", () => {
    expect(officeShownUid(grid([claude(1, "/repo"), claude(2, WORKSPACE)], { expanded: 2 }), WORKSPACE)).toBe(2);
  });

  it("is null for an enlarged terminal, and when nothing is enlarged", () => {
    expect(officeShownUid(grid([claude(1, "/repo"), claude(2, WORKSPACE)], { expanded: 1 }), WORKSPACE)).toBeNull();
    expect(officeShownUid(grid([claude(2, WORKSPACE)]), WORKSPACE)).toBeNull();
  });
});

const shown = (cells: Cell[], expanded: number | null): GridState => ({ cells, expanded, page: 0, nextUid: 10, sortMode: "manual" });

describe("newOfficeChat", () => {
  it("starts another Claude session in the workspace and shows it, leaving the old one running", () => {
    const next = newOfficeChat(shown([claude(1, WORKSPACE)], 1), WORKSPACE);
    expect(next.expanded).toBe(10);
    expect(next.cells.map((cell) => cell.uid)).toEqual([1, 10]);
    expect(next.cells[1]).toMatchObject({ session: null, cwd: WORKSPACE, autoStart: true });
  });

  it("changes nothing when the grid is full", () => {
    const full = shown(
      Array.from({ length: MAX_TERMINALS }, (_unused, uid) => claude(uid, "/repo")),
      0,
    );
    expect(newOfficeChat(full, WORKSPACE)).toBe(full);
    expect(officeHasRoom(full)).toBe(false);
  });

  // A connection outlives its cell under the cell's number, and a cell naming no session takes
  // over the connection that has its number: the new chat showed an earlier conversation.
  it("gives the new cell a number no terminal connection still holds", () => {
    const held = new Set([10, 11]);
    const next = newOfficeChat(shown([claude(1, WORKSPACE)], 1), WORKSPACE, (uid) => held.has(uid));
    expect(next.cells.map((cell) => cell.uid)).toEqual([1, 12]);
    expect(next.expanded).toBe(12);
    expect(next.nextUid).toBe(13);
  });
});

describe("openOfficeChat, with a connection left under the next number", () => {
  it("resumes the chosen conversation in a cell of a free number", () => {
    const chat: OfficeChat = { id: "11111111-1111-4111-8111-111111111111", title: "t", mtime: 1, account: null, state: "free", uid: null };
    const next = openOfficeChat(shown([claude(1, WORKSPACE)], 1), chat, WORKSPACE, (uid) => uid === 10);
    expect(next.cells.at(-1)).toMatchObject({ uid: 11, session: chat.id });
    expect(next.expanded).toBe(11);
  });
});

describe("officeChats", () => {
  const rows = [
    { id: "a", title: "older", mtime: 100 },
    { id: "b", title: "newest", mtime: 300 },
    { id: "c", title: "held", mtime: 200, attached: true },
    { id: "d", title: "running here", mtime: 50, runningKey: "s2" },
  ];

  it("lists the newest first, each marked with what choosing it would do", () => {
    const chats = officeChats(rows, shown([claude(1, WORKSPACE, { session: "b" }), claude(2, WORKSPACE)], 1), WORKSPACE);
    expect(chats.map((chat) => [chat.title, chat.state, chat.uid])).toEqual([
      ["newest", "current", 1],
      ["held", "busy", null],
      ["older", "free", null],
      ["running here", "open", 2],
    ]);
  });

  it("resumes a running conversation by its running key", () => {
    const [chat] = officeChats([{ id: "d", title: "t", mtime: 1, runningKey: "k" }], shown([], null), WORKSPACE);
    expect(chat?.id).toBe("k");
  });
});

describe("officeChats, for a chat not written yet", () => {
  it("lists the workspace cell no conversation belongs to, first, so it can be come back to", () => {
    const cells: Cell[] = [
      claude(1, WORKSPACE, { session: "b" }),
      { uid: 2, id: "test-cell-2", session: null, cwd: WORKSPACE, autoStart: true },
      claude(3, "/repo"),
    ];
    const chats = officeChats([{ id: "b", title: "written", mtime: 5 }], shown(cells, 1), WORKSPACE);
    expect(chats.map((chat) => [chat.title, chat.state, chat.uid, chat.mtime])).toEqual([
      ["", "open", 2, null],
      ["written", "current", 1, 5],
    ]);
  });
});

describe("agoIn", () => {
  const NOW = 10 * 24 * 3600_000;
  it("counts in minutes, hours and days, in the given language", () => {
    expect(agoIn("en", NOW - 5 * 60_000, NOW)).toBe("5 min. ago");
    expect(agoIn("en", NOW - 3 * 3600_000, NOW)).toBe("3 hr. ago");
    expect(agoIn("ja", NOW - 5 * 60_000, NOW)).toBe("5 分前");
    expect(agoIn("en", NOW - 3 * 24 * 3600_000, NOW)).toBe("3 days ago");
  });

  it("does not count below a minute, or into the future", () => {
    expect(agoIn("en", NOW - 20_000, NOW)).toBe("now");
    expect(agoIn("en", NOW + 60_000, NOW)).toBe("now");
  });
});

describe("openOfficeChat", () => {
  const chat = (extra: Partial<OfficeChat>): OfficeChat => ({ id: "a", title: "t", mtime: 1, account: null, state: "free", uid: null, ...extra });

  it("shows the cell that already holds the conversation", () => {
    const next = openOfficeChat(shown([claude(1, WORKSPACE), claude(2, WORKSPACE)], 1), chat({ state: "open", uid: 2 }), WORKSPACE);
    expect(next.expanded).toBe(2);
    expect(next.cells).toHaveLength(2);
  });

  it("resumes a free one in a cell of its own, in the workspace", () => {
    const next = openOfficeChat(shown([claude(1, WORKSPACE)], 1), chat({ account: "work" }), WORKSPACE);
    expect(next.expanded).toBe(10);
    expect(next.cells[1]).toEqual({ uid: 10, id: expect.any(String), session: "a", cwd: WORKSPACE, account: "work" });
  });

  it("leaves one held by another window where it is", () => {
    const before = shown([claude(1, WORKSPACE)], 1);
    expect(openOfficeChat(before, chat({ state: "busy" }), WORKSPACE)).toBe(before);
  });
});

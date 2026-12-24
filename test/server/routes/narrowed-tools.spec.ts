// @vitest-environment node
import { describe, it, expect } from "vitest";

import express from "express";
import { narrowedTools, mountToolRoutes, type ToolSummary } from "../../../server/routes/tool-routes.js";
import { activity } from "../../../server/session/registry.js";
import { createToolStores } from "../../../server/session/tool-store.js";
import { routeCall } from "../../helpers/routeCall";
import { makeTempDir } from "../../support/tempDir";
import type { ToolGroup } from "../../../common/toolGroups.js";

const TOOLS: ToolSummary[] = [
  { toolName: "presentDocument", title: "presentDocument" },
  { toolName: "presentHtml", title: "presentHtml" },
  { toolName: "manageCollection", title: "manageCollection" },
  { toolName: "generateImage", title: "generateImage" },
  { toolName: "spawnBackgroundChat", title: "spawnBackgroundChat" },
];
const names = (tools: ToolSummary[]) => tools.map((t) => t.toolName);

describe("narrowedTools", () => {
  // REGRESSION. An empty group list means opposite things for the two kinds of session, and
  // treating both as "cannot narrow, answer with everything" reported the full tool list for a
  // grid cell whose directory had registered no MCP at all — so the UI offered a Canvas button
  // that opened a panel nothing could ever fill.
  it("gives a grid cell with nothing registered nothing", () => {
    expect(narrowedTools(TOOLS, [], true)).toEqual([]);
  });

  // The single view carries the whole GUI MCP on --mcp-config and never connects to a group
  // URL, so it learns no groups and nonetheless has every tool. Same empty list, opposite answer.
  it("gives a non-grid session everything, groups or not", () => {
    expect(names(narrowedTools(TOOLS, [], false))).toEqual(names(TOOLS));
  });

  it("gives a grid cell exactly the groups it reached us on", () => {
    expect(names(narrowedTools(TOOLS, ["render"], true))).toEqual(["presentDocument", "presentHtml"]);
    expect(names(narrowedTools(TOOLS, ["render", "media"], true))).toEqual(["presentDocument", "presentHtml", "generateImage"]);
  });

  // Ungrouped tools reach no group URL, so a grid cell that registered its tools a group at a
  // time cannot have one — however many groups it registered.
  it("does not give an ungrouped tool to a cell that registered groups", () => {
    const all = narrowedTools(TOOLS, ["render", "data", "media", "external"], true);
    expect(names(all)).not.toContain("spawnBackgroundChat");
    expect(names(narrowedTools(TOOLS, [], false))).toContain("spawnBackgroundChat");
  });

  // ...but a grid cell CAN carry the whole GUI MCP now — a workspace cell does, and so does an
  // adopted chat — and then it really does have the ungrouped tools. Reported live:
  // spawnBackgroundChat was missing from a cell that could call it, because "is a grid cell" was
  // standing in for "has only what its directory registered", and those came apart.
  it("gives a grid cell everything when it carries the whole GUI MCP", () => {
    expect(names(narrowedTools(TOOLS, ["render", "data", "media", "external"], true, true))).toEqual(names(TOOLS));
    // The groups it happens to have learned are irrelevant to that: the full MCP is the fact.
    expect(names(narrowedTools(TOOLS, [], true, true))).toEqual(names(TOOLS));
  });

  // The distinction the flag exists for. Four groups is not the same statement as the whole MCP.
  it("tells a four-group directory apart from a session with the whole MCP", () => {
    const registered = narrowedTools(TOOLS, ["render", "data", "media", "external"], true, false);
    const whole = narrowedTools(TOOLS, ["render", "data", "media", "external"], true, true);
    expect(names(whole)).toContain("spawnBackgroundChat");
    expect(names(registered)).not.toContain("spawnBackgroundChat");
    // Everything else is common to both — only the ungrouped tools differ.
    expect(names(registered)).toEqual(names(whole).filter((n) => n !== "spawnBackgroundChat"));
  });

  it("does not mutate the list it was given", () => {
    narrowedTools(TOOLS, ["render"], true);
    expect(TOOLS).toHaveLength(5);
  });
});

// A session a spawnBackgroundChat caller limited (#3033) has exactly its restriction's groups,
// whatever else is true of it — the MCP routes serve that and nothing more, so the pane must not
// list more. Checked against every combination of the other three inputs.
describe("a session limited to some tool groups", () => {
  const learned: ToolGroup[][] = [[], ["render", "data"]];
  const combos = [false, true].flatMap((isGrid) => [false, true].flatMap((hasAll) => learned.map((groups) => ({ isGrid, hasAll, groups }))));

  it("lists only its groups' tools, never an ungrouped one", () => {
    for (const { isGrid, hasAll, groups } of combos) {
      const listed = names(narrowedTools(TOOLS, groups, isGrid, hasAll, ["render"]));
      expect(listed, JSON.stringify({ isGrid, hasAll, groups })).toEqual(["presentDocument", "presentHtml"]);
    }
  });

  it("lists nothing when limited to no group", () => {
    for (const { isGrid, hasAll, groups } of combos) {
      expect(narrowedTools(TOOLS, groups, isGrid, hasAll, [])).toEqual([]);
    }
  });

  it("changes nothing for a session that was never limited", () => {
    for (const { isGrid, hasAll, groups } of combos) {
      expect(narrowedTools(TOOLS, groups, isGrid, hasAll, null)).toEqual(narrowedTools(TOOLS, groups, isGrid, hasAll));
    }
  });
});

// The route has to hand the restriction to narrowedTools — a pure function told nothing narrows
// nothing, and every check above stays green while the pane lists every tool.
describe("GET /api/tools for a limited session", () => {
  const LIMITED = "11111111-2222-4333-8444-555555555555";
  const app = express();
  mountToolRoutes(app, {
    stores: createToolStores({ publish: () => {}, root: makeTempDir("mt-narrowed-tools-") }),
    toolSummaries: TOOLS,
    sessionToolGroups: () => [],
    sessionToolGroupsHydrated: Promise.resolve(),
    hasAllGuiTools: () => false,
    allToolsSessionsHydrated: Promise.resolve(),
    guiGroupRestriction: (id) => (id === LIMITED ? ["render"] : null),
    guiGroupRestrictionsHydrated: Promise.resolve(),
    isGridSession: () => false,
    devTerminalSessionsHydrated: Promise.resolve(),
    guiOnlyHistory: () => false,
    publish: () => {},
    sessionChannel: (id) => id,
    questionPaneEnabled: () => false,
  });
  const call = routeCall(app);
  const listed = async (id: string): Promise<unknown> => {
    const { tools } = (await call(`/api/tools?sessionId=${id}`)).body;
    return Array.isArray(tools) ? tools.map((tool: unknown) => (typeof tool === "object" && tool !== null && "toolName" in tool ? tool.toolName : null)) : null;
  };

  it("lists only the restriction's tools", async () => {
    expect(await listed(LIMITED)).toEqual(["presentDocument", "presentHtml"]);
  });

  it("lists every tool for a chat session that was never limited", async () => {
    expect(await listed("11111111-2222-4333-8444-666666666666")).toEqual(names(TOOLS));
  });
});

// The chat view is served a session's dialog whatever the pane's setting says (#3610): under the
// chat the terminal is covered, which is the phone's case, and the phone is not gated on it either.
describe("/api/question for the chat view", () => {
  const ID = "11111111-2222-4333-8444-777777777777";
  const app = express();
  app.use(express.json());
  const stores = createToolStores({ publish: () => {}, root: makeTempDir("mt-chat-question-") });
  mountToolRoutes(app, {
    stores,
    toolSummaries: TOOLS,
    sessionToolGroups: () => [],
    sessionToolGroupsHydrated: Promise.resolve(),
    hasAllGuiTools: () => false,
    allToolsSessionsHydrated: Promise.resolve(),
    guiGroupRestriction: () => null,
    guiGroupRestrictionsHydrated: Promise.resolve(),
    isGridSession: () => false,
    devTerminalSessionsHydrated: Promise.resolve(),
    guiOnlyHistory: () => false,
    publish: () => {},
    sessionChannel: (id) => id,
    questionPaneEnabled: () => false,
    permissionPending: async () => dialogPending,
    idleNudge: () => false,
  });
  const call = routeCall(app);
  let dialogPending = false;
  const QUESTIONS = [{ question: "Which one?", header: "Pick", multiSelect: false, options: [{ label: "A" }, { label: "B" }] }];

  it("answers null to the pane while the setting is off, and the dialog to the chat", async () => {
    await stores.recordToolCallStart(ID, { toolUseId: "t1", toolName: "AskUserQuestion", toolInput: { questions: QUESTIONS } });
    expect((await call(`/api/question/${ID}`)).body).toEqual({ question: null });
    const { question } = (await call(`/api/question/${ID}?surface=chat`)).body;
    expect(question).toMatchObject({ sessionId: ID, toolUseId: "t1" });
  });

  it("says whether the session is stuck on a dialog, beside the question", async () => {
    // False here: what an idle nudge looks like. Both read "blocked" to a client.
    // And whether "no dialog" is the idle nudge: false too — a turn that went on after its dialog
    // reads the same to a client, and is not idle.
    expect((await call(`/api/question/${ID}?surface=chat`)).body).toMatchObject({ dialogPending: false, idleNudge: false });
    dialogPending = true;
    expect((await call(`/api/question/${ID}?surface=chat`)).body).toMatchObject({ dialogPending: true });
    dialogPending = false;
  });

  it("refuses the pane's answer while the setting is off, and takes the chat's as far as the dialog check", async () => {
    const post = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ toolUseId: "gone", picks: [[0]] }) };
    const pane = await call(`/api/question/${ID}/answer`, post);
    expect(pane.status).toBe(409);
    expect(pane.body).toEqual({ ok: false, reason: "closed" });
    // Past the gate, the request is judged like any other: a malformed one is a 400, which the
    // gate's own refusal never is.
    const chat = await call(`/api/question/${ID}/answer?surface=chat`, { ...post, body: JSON.stringify({}) });
    expect(chat.status).toBe(400);
    expect((await call(`/api/question/${ID}/answer?surface=overview`, { ...post, body: JSON.stringify({}) })).status).toBe(400);
  });

  // No terminal here, so an answer the host accepts gets as far as "unwritable".
  it("holds every client to a question on the record, and the Overview, whose card may be old, to one this process saw open", async () => {
    await stores.recordToolCallStart(ID, { toolUseId: "t9", toolName: "AskUserQuestion", toolInput: { questions: QUESTIONS } });
    const post = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ toolUseId: "t9", picks: [[0]] }) };
    const answered = async (surface: string) => (await call(`/api/question/${ID}/answer?surface=${surface}`, post)).body;
    expect(await answered("overview")).toEqual({ ok: false, reason: "closed" });
    activity.set(ID, { dialogs: [{ kind: "question", at: 1, toolUseId: "t9" }] });
    expect(await answered("chat")).toEqual({ ok: false, reason: "unwritable" });
    expect(await answered("overview")).toEqual({ ok: false, reason: "closed" });
    activity.delete(ID);
  });
});

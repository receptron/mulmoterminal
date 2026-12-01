import { describe, it, expect } from "vitest";

import {
  TOOL_GROUPS,
  isToolGroup,
  groupOfTool,
  toolsInGroup,
  toolGroupServerId,
  GUI_SERVER_ID,
  LEGACY_GUI_SERVER_IDS,
  AUTO_ALLOWED_TOOLS,
  NEVER_AUTO_APPROVED_TOOLS,
  CANVAS_TOOL_GROUPS,
  TOOL_GROUP_HEADINGS,
  hasCanvasGroup,
  hasCollectionsGroup,
  COLLECTIONS_TOOL_GROUPS,
} from "../../common/toolGroups.js";

describe("tool groups", () => {
  it("classifies the drawing tools as render", () => {
    expect(groupOfTool("presentDocument")).toBe("render");
    expect(groupOfTool("presentForm")).toBe("render");
    expect(groupOfTool("presentChart")).toBe("render");
    expect(groupOfTool("presentHtml")).toBe("render");
    expect(groupOfTool("presentShapeScript")).toBe("render");
    // It draws and writes nothing (the save is the user's browser download), so any cell with the Canvas has it.
    expect(groupOfTool("retouchPhoto")).toBe("render");
    expect(groupOfTool("composeLayers")).toBe("render");
    expect(groupOfTool("drawVector")).toBe("render");
    expect(groupOfTool("animateVector")).toBe("render");
    expect(groupOfTool("editVideo")).toBe("render");
    // Beside presentShapeScript on purpose: a cell that can show a 3D model should be
    // able to check one, and a directory enabling Canvas gets the pair or neither.
    expect(groupOfTool("renderShapeScript")).toBe("render");
    expect(groupOfTool("exportShapeScriptUsdz")).toBe("render");
    expect(groupOfTool("exportShapeScriptStl")).toBe("render");
    // In render by the owner's decision, not by the group's definition: its script is code
    // run in this server's process. common/toolGroups.ts says so where it is listed.
    expect(groupOfTool("presentBrep")).toBe("render");
  });

  // The blast-radius split is the whole point of the grouping: only `render` is auto-allowed,
  // so a tool landing in the wrong group is a tool running without a permission prompt.
  it("keeps the tools with side effects out of render", () => {
    expect(groupOfTool("manageCollection")).toBe("data");
    expect(groupOfTool("manageAccounting")).toBe("data");
    expect(groupOfTool("generateImage")).toBe("media");
    expect(groupOfTool("presentMulmoScript")).toBe("media");
    expect(groupOfTool("google")).toBe("external");
    expect(groupOfTool("readXPost")).toBe("external");
    expect(groupOfTool("searchX")).toBe("external");
    // Publishes and deletes under the user's account: prompts on every launch path, not render's free pass.
    expect(groupOfTool("manageShapeScript")).toBe("external");
    expect(groupOfTool("useSharedApp")).toBe("external");
  });

  // The Canvas panel's empty state is built from this, so a group that under-reports its members
  // silently drops a tool from the only place the user can read about it.
  it("lists a group's members, and agrees with groupOfTool", () => {
    const render = toolsInGroup("render");
    expect(render).toContain("presentHtml");
    expect(render).toContain("presentChart");
    for (const tool of render) expect(groupOfTool(tool)).toBe("render");
    // `plugins` alone has no member here: its tools come from the workspace ledger at boot.
    for (const group of TOOL_GROUPS) expect(toolsInGroup(group).length > 0, group).toBe(group !== "plugins");
  });

  it("puts no tool in two groups", () => {
    const all = TOOL_GROUPS.flatMap((group) => toolsInGroup(group));
    expect(new Set(all).size).toBe(all.length);
  });

  // Absent on purpose, not by omission — it starts another session, which no group describes.
  it("leaves spawnBackgroundChat in no group", () => {
    expect(groupOfTool("spawnBackgroundChat")).toBeNull();
  });

  it("reports an unknown tool as ungrouped rather than throwing", () => {
    expect(groupOfTool("somePluginAddedTomorrow")).toBeNull();
  });

  // A prototype-chain lookup would resolve these to a function and hand back a truthy
  // "group" — the same trap the plugin dispatch map documents.
  it("does not resolve prototype members as a group", () => {
    expect(groupOfTool("constructor")).toBeNull();
    expect(groupOfTool("__proto__")).toBeNull();
    expect(groupOfTool("toString")).toBeNull();
  });

  it("names each group's expected MCP server id", () => {
    expect(toolGroupServerId("render")).toBe("mulmoterminal-render");
    expect(TOOL_GROUPS.map(toolGroupServerId)).toEqual([
      "mulmoterminal-render",
      "mulmoterminal-data",
      "mulmoterminal-media",
      "mulmoterminal-external",
      "mulmoterminal-plugins",
    ]);
  });

  // The client prefixes EVERY tool with this id (`mcp__mt__presentChart`,
  // `mcp-mt-presentChart`), so its length is paid once per tool name in every listing. Short is
  // the point of the constant; a "clearer" rename here spends that budget again.
  it("keeps the single-view server id short, and distinct from every group id", () => {
    expect(GUI_SERVER_ID).toBe("mt");
    expect(GUI_SERVER_ID.length).toBeLessThanOrEqual(4);
    expect(TOOL_GROUPS.map(toolGroupServerId)).not.toContain(GUI_SERVER_ID);
  });

  // Not live, and must not be dropped: the reserved-id list and the Antigravity config merge both
  // recognise our own past output by these, so removing one lets a stale entry outlive us (or lets
  // a user claim an id an older session still writes).
  it("remembers the ids the single-view server shipped under before", () => {
    expect(LEGACY_GUI_SERVER_IDS).toContain("mulmoterminal-gui");
    expect(LEGACY_GUI_SERVER_IDS).not.toContain(GUI_SERVER_ID);
  });

  // Per TOOL, not per group: "which tools may this directory reach" and "which may run without
  // asking" are different questions, and presentDocument is the case that forces them apart —
  // its execute resolves image placeholders through the image backend, a PAID call. Auto-
  // allowing it would let a model spend money under a switch labelled "let the agent draw".
  it("auto-allows only tools that call nothing external", () => {
    expect(AUTO_ALLOWED_TOOLS).toEqual([
      "presentForm",
      "presentChart",
      "presentSpreadsheet",
      "presentHtml",
      "presentShapeScript",
      "renderShapeScript",
      "exportShapeScriptUsdz",
      "exportShapeScriptStl",
      "presentBrep",
      "showInPane",
      "requestCheck",
      "retouchPhoto",
      "composeLayers",
      "drawVector",
      "animateVector",
      "editVideo",
    ]);
    expect(AUTO_ALLOWED_TOOLS).not.toContain("presentDocument");
  });

  // The two approval paths have to agree, and nothing asserted that until they didn't:
  // AUTO_ALLOWED_TOOLS governs GRID cells, while the workspace passes allowedToolNames(),
  // which approves everything not in NEVER_AUTO_APPROVED_TOOLS. A tool left off the first
  // list but not added to the second prompts in a cell and runs unattended in the
  // workspace — no stated policy, and invisible (codex on #2010).
  it("does not leave a tool prompted in a cell but auto-approved in the workspace", () => {
    for (const name of AUTO_ALLOWED_TOOLS) {
      expect(NEVER_AUTO_APPROVED_TOOLS, `${name} is auto-allowed and must not also be always-prompted`).not.toContain(name);
    }
    // The gap is the other direction: a render tool on NEITHER list is auto-approved in
    // the workspace regardless, so its absence from AUTO_ALLOWED_TOOLS buys nothing there.
    const unstated = toolsInGroup("render").filter((name) => !AUTO_ALLOWED_TOOLS.includes(name) && !NEVER_AUTO_APPROVED_TOOLS.includes(name));
    // `presentDocument` is the one, and it is PRE-EXISTING rather than new: it is kept off
    // AUTO_ALLOWED_TOOLS because its image fill is a paid call, but nothing puts it on the
    // always-prompted list, so the workspace spends that money without asking. Pinned as
    // the current state rather than quietly tolerated — deciding it is a policy call about
    // money, not a detail of the renderShapeScript port that found it. When it is decided,
    // this line fails and says so.
    expect(unstated).toEqual(["presentDocument"]);
  });

  // They still have to BE render tools — a directory that enabled Canvas is what grants them.
  it("auto-allows nothing outside the render group", () => {
    for (const name of AUTO_ALLOWED_TOOLS) expect(groupOfTool(name)).toBe("render");
  });

  it("accepts only the real group names", () => {
    expect(isToolGroup("render")).toBe(true);
    expect(isToolGroup("gui")).toBe(false);
    expect(isToolGroup(undefined)).toBe(false);
  });
});

// The launcher switches, the panel's availability check and the server all decide on these same
// groups. Written as literals at each site, a rename would break Canvas detection silently and
// with no type error — which is what the repo's "shared wire values live in common/" rule is for.
describe("CANVAS_TOOL_GROUPS", () => {
  it("names only real groups", () => {
    for (const group of CANVAS_TOOL_GROUPS) expect(TOOL_GROUPS).toContain(group);
  });

  // Both groups DRAW into the same pane; they are two switches because a media call costs money
  // and writes files where a render call stops at the pane.
  it("covers the drawing tools of both groups", () => {
    expect(CANVAS_TOOL_GROUPS).toContain(groupOfTool("presentHtml"));
    expect(CANVAS_TOOL_GROUPS).toContain(groupOfTool("presentDocument"));
    expect(CANVAS_TOOL_GROUPS).toContain(groupOfTool("generateImage"));
    expect(CANVAS_TOOL_GROUPS).toContain(groupOfTool("presentMulmoScript"));
  });

  // The groups a session cannot draw with. Counting one of them would open a Canvas pane that
  // nothing can ever fill.
  it("leaves out the groups that draw nothing", () => {
    expect(CANVAS_TOOL_GROUPS).not.toContain("data");
    expect(CANVAS_TOOL_GROUPS).not.toContain("external");
  });

  // Asked of whatever the server reported, which arrives as untyped JSON.
  it("detects a canvas group in a reported group list", () => {
    expect(hasCanvasGroup(["render"])).toBe(true);
    expect(hasCanvasGroup(["data", "media"])).toBe(true);
    expect(hasCanvasGroup(["data", "external"])).toBe(false);
    expect(hasCanvasGroup([])).toBe(false);
    expect(hasCanvasGroup(["renderer"])).toBe(false);
    expect(hasCanvasGroup(undefined)).toBe(false);
    expect(hasCanvasGroup("render")).toBe(false);
  });
});

// The Collections pane is a window onto the `data` store, so the button that opens it is absent
// where that group is not registered. The group has to be the one manageCollection is served
// under, or the button hides itself from directories that do have the tools.
describe("COLLECTIONS_TOOL_GROUPS", () => {
  it("is the group manageCollection and presentCollection belong to", () => {
    for (const tool of ["manageCollection", "presentCollection"] as const) {
      expect(COLLECTIONS_TOOL_GROUPS).toContain(groupOfTool(tool));
    }
  });

  it("does not include a group that carries no collection tool", () => {
    expect(COLLECTIONS_TOOL_GROUPS).not.toContain("render");
    expect(COLLECTIONS_TOOL_GROUPS).not.toContain("media");
  });

  it("detects a collections group in a reported group list", () => {
    expect(hasCollectionsGroup(["data"])).toBe(true);
    expect(hasCollectionsGroup(["render", "data"])).toBe(true);
    expect(hasCollectionsGroup(["render", "media"])).toBe(false);
    expect(hasCollectionsGroup([])).toBe(false);
    expect(hasCollectionsGroup(["database"])).toBe(false);
    expect(hasCollectionsGroup(undefined)).toBe(false);
    expect(hasCollectionsGroup("data")).toBe(false);
  });
});

// The launcher draws one switch per group and labels it from here. A group with no heading would
// render a blank label, and the Record type only catches that for a group added in the same
// commit as its heading — this catches the value being emptied.
describe("TOOL_GROUP_HEADINGS", () => {
  it("names every group", () => {
    for (const group of TOOL_GROUPS) expect(TOOL_GROUP_HEADINGS[group]?.trim()).toBeTruthy();
  });

  // The two groups that draw share a heading on purpose — they are one feature with two costs.
  // `plugins` draws in the Canvas too, but its switch turns on code the user installed rather than
  // anything this app ships, so it is named for that.
  it("gives the drawing groups the Canvas heading, and installed plugins their own", () => {
    for (const group of CANVAS_TOOL_GROUPS) expect(TOOL_GROUP_HEADINGS[group]).toBe(group === "plugins" ? "Installed plugins" : "Canvas");
    expect(TOOL_GROUP_HEADINGS.data).not.toBe("Canvas");
    expect(TOOL_GROUP_HEADINGS.external).not.toBe("Canvas");
  });
});

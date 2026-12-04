// @vitest-environment node
import { describe, it, expect } from "vitest";

import {
  offeredTools,
  routeToolCall,
  describeTool,
  groupsWithin,
  SUBMIT_TRANSLATION_TOOL_NAME,
  type PluginToolDefinition,
  type OfferedTool,
  withoutWithheld,
} from "../../../server/mcp/tool-gate.js";

const WORKER_TOOL: OfferedTool = {
  name: SUBMIT_TRANSLATION_TOOL_NAME,
  description: "Report the finished translation.",
  inputSchema: { type: "object", properties: { translations: { type: "array" } } },
};

const PLUGINS: PluginToolDefinition[] = [
  { name: "manageCollection", description: "Read and write collections.", parameters: { type: "object", properties: { action: { type: "string" } } } },
  { name: "presentHtml", description: "Show an HTML artifact.", prompt: "Prefer this over printing HTML.", parameters: { type: "object" } },
  { name: "spawnBackgroundChat", description: "Start another session." },
];

const names = (tools: OfferedTool[]) => tools.map((tool) => tool.name);

// A hidden translation worker is fed untrusted sentence content with its tools auto-allowed,
// so nothing stops it at a permission prompt. These two rules are what keeps an injected
// string from reaching a real tool.
describe("the translation worker's tool gate", () => {
  describe("what a worker is offered", () => {
    it("offers the worker exactly one tool", () => {
      expect(offeredTools(true, PLUGINS, WORKER_TOOL)).toEqual([WORKER_TOOL]);
    });

    it("offers a worker no plugin tool, however many there are", () => {
      expect(names(offeredTools(true, PLUGINS, WORKER_TOOL))).not.toContain("manageCollection");
      expect(offeredTools(true, PLUGINS, WORKER_TOOL)).toHaveLength(1);
    });
  });

  describe("what a worker may call", () => {
    it("lets it report its translation", () => {
      expect(routeToolCall(SUBMIT_TRANSLATION_TOOL_NAME, true)).toEqual({ kind: "submit-translation" });
    });

    // The second layer: the list is only a list, and a model can name a tool it was never
    // shown — the name is exactly what an injected string would supply.
    it.each(["manageCollection", "spawnBackgroundChat", "presentHtml", "manageAccounting"])("refuses %s even though it was never offered", (name) => {
      const route = routeToolCall(name, true);
      expect(route.kind).toBe("refused");
    });

    it("names the refused tool, so the model can tell what it did wrong", () => {
      const route = routeToolCall("manageCollection", true);
      expect(route.kind === "refused" && route.message).toContain("manageCollection");
      expect(route.kind === "refused" && route.message).toContain("submitTranslation");
    });

    // Near-misses matter: the check is an exact match, so anything that merely looks like
    // the worker tool has to fall through to the refusal rather than the submit path.
    it.each(["submitTranslations", "SubmitTranslation", "submit_translation", " submitTranslation", "submitTranslation ", ""])(
      "refuses the look-alike %o",
      (name) => {
        expect(routeToolCall(name, true).kind).toBe("refused");
      },
    );
  });

  describe("an ordinary session is unaffected", () => {
    it("is offered every plugin, in order", () => {
      expect(names(offeredTools(false, PLUGINS, WORKER_TOOL))).toEqual(["manageCollection", "presentHtml", "spawnBackgroundChat"]);
    });

    it("is not offered the worker-only tool", () => {
      expect(names(offeredTools(false, PLUGINS, WORKER_TOOL))).not.toContain(SUBMIT_TRANSLATION_TOOL_NAME);
    });

    it("dispatches whatever it calls", () => {
      expect(routeToolCall("manageCollection", false)).toEqual({ kind: "dispatch" });
      expect(routeToolCall("anything-at-all", false)).toEqual({ kind: "dispatch" });
    });

    // The tool is not offered to an ordinary session, so naming it is the same move the
    // refusal above exists for. What used to stop it was the session having no translation
    // pending — a 404 raised elsewhere, not a decision taken here.
    it("is refused the worker-only tool rather than reaching the hand-off", () => {
      expect(routeToolCall(SUBMIT_TRANSLATION_TOOL_NAME, false).kind).toBe("refused");
    });

    // The worker's refusal tells it to call submitTranslation instead; saying that to a
    // session that has no such tool would send it back for another try at the same wall.
    it("is not told to call submitTranslation instead", () => {
      const route = routeToolCall(SUBMIT_TRANSLATION_TOOL_NAME, false);
      expect(route.kind === "refused" && route.message).toBe('Tool "submitTranslation" is not available.');
    });
  });

  describe("edge cases in the offered list", () => {
    it("offers nothing when no plugin is enabled", () => {
      expect(offeredTools(false, [], WORKER_TOOL)).toEqual([]);
    });

    it("still offers the worker its tool when no plugin is enabled", () => {
      expect(offeredTools(true, [], WORKER_TOOL)).toEqual([WORKER_TOOL]);
    });

    // MCP requires the field, and a tool without one is dropped by some clients.
    it("gives a definition with no parameters an empty object schema", () => {
      const [, , noParams] = offeredTools(false, PLUGINS, WORKER_TOOL);
      expect(noParams.inputSchema).toEqual({ type: "object", properties: {} });
    });

    it("passes a declared schema through untouched", () => {
      const [collection] = offeredTools(false, PLUGINS, WORKER_TOOL);
      expect(collection.inputSchema).toEqual(PLUGINS[0].parameters);
    });
  });
});

// The host's usage guidance is not part of the schema the model receives, so it only reaches
// the model by riding in the description.
describe("describeTool", () => {
  it("folds the prompt in after the description", () => {
    expect(describeTool({ name: "x", description: "What it does.", prompt: "When to use it." })).toBe("What it does.\n\nWhen to use it.");
  });

  it("leaves a description without a prompt alone", () => {
    expect(describeTool({ name: "x", description: "What it does." })).toBe("What it does.");
  });

  it("uses the prompt alone when there is no description", () => {
    expect(describeTool({ name: "x", prompt: "When to use it." })).toBe("When to use it.");
  });

  it("produces an empty string when there is neither", () => {
    expect(describeTool({ name: "x" })).toBe("");
  });
});

// A group URL exists so a directory can switch a SUBSET of the GUI tools on through Claude
// Code's own per-folder MCP config. Both layers matter for the same reason they do for the
// worker gate: not offering a tool is not a control, because a model can name one it was
// never shown.
describe("the tool-group gate", () => {
  describe("what a group URL offers", () => {
    it("offers only the group's tools", () => {
      expect(names(offeredTools(false, PLUGINS, WORKER_TOOL, "render"))).toEqual(["presentHtml"]);
      expect(names(offeredTools(false, PLUGINS, WORKER_TOOL, "data"))).toEqual(["manageCollection"]);
    });

    it("offers nothing for a group none of the tools belong to", () => {
      expect(names(offeredTools(false, PLUGINS, WORKER_TOOL, "media"))).toEqual([]);
    });

    // The map can go stale when a plugin is added; this is the direction it fails in.
    it("withholds an unclassified tool from every group", () => {
      for (const group of ["render", "data", "media", "external"] as const) {
        expect(names(offeredTools(false, PLUGINS, WORKER_TOOL, group))).not.toContain("spawnBackgroundChat");
      }
    });

    // The single view's URL, which must keep offering everything.
    it("offers every tool when no group is given", () => {
      expect(names(offeredTools(false, PLUGINS, WORKER_TOOL))).toEqual(["manageCollection", "presentHtml", "spawnBackgroundChat"]);
    });

    // The worker gate is the narrower one and has to win: a translation worker reached through
    // a group URL still gets its one tool, never the group's.
    it("still gives a translation worker submitTranslation alone", () => {
      expect(names(offeredTools(true, PLUGINS, WORKER_TOOL, "render"))).toEqual([SUBMIT_TRANSLATION_TOOL_NAME]);
    });
  });

  describe("what a group URL will actually run", () => {
    it("dispatches a tool that is in the group", () => {
      expect(routeToolCall("presentHtml", false, "render")).toEqual({ kind: "dispatch" });
    });

    it("refuses a real tool from another group, even though it was never offered", () => {
      const route = routeToolCall("manageCollection", false, "render");
      expect(route.kind).toBe("refused");
      expect(route.kind === "refused" && route.message).toContain("render");
    });

    it("refuses an unclassified tool", () => {
      expect(routeToolCall("spawnBackgroundChat", false, "render").kind).toBe("refused");
    });

    it("dispatches anything when no group is given", () => {
      expect(routeToolCall("manageCollection", false)).toEqual({ kind: "dispatch" });
      expect(routeToolCall("spawnBackgroundChat", false)).toEqual({ kind: "dispatch" });
    });

    it("refuses the worker's tool on a group URL like it does anywhere else", () => {
      expect(routeToolCall(SUBMIT_TRANSLATION_TOOL_NAME, false, "render").kind).toBe("refused");
    });
  });
});

// Removing `--strict-mcp-config` (#1338, #1385) is what lets a directory's own group registration
// and our all-tools url reach the same session. Both urls are ours, so the overlap is settled here
// rather than by a CLI flag: the group stands down, and the session keeps ONE name per action.
describe("a group URL on a session that already carries every tool", () => {
  it("offers nothing, so the same tool cannot arrive under two names", () => {
    expect(names(offeredTools(false, PLUGINS, WORKER_TOOL, "render", true))).toEqual([]);
    expect(names(offeredTools(false, PLUGINS, WORKER_TOOL, "data", true))).toEqual([]);
  });

  // The half that would break the feature instead of the duplicate: standing down is a property of
  // the GROUP url, and the all-tools url is where those tools now live.
  it("leaves the all-tools url offering everything", () => {
    expect(names(offeredTools(false, PLUGINS, WORKER_TOOL, null, true))).toEqual(["manageCollection", "presentHtml", "spawnBackgroundChat"]);
  });

  // Second layer, same reason as every other gate here: not offering a tool is not a control.
  it("refuses a tool named anyway, and says where it actually is", () => {
    const route = routeToolCall("presentHtml", false, "render", true);
    expect(route.kind).toBe("refused");
    // The message has to be actionable — "not in this group" would be true and useless, since the
    // session can call this very tool right now on its other server.
    expect(route.kind === "refused" && route.message).toContain("all-tools");
  });

  it("still dispatches on the all-tools url", () => {
    expect(routeToolCall("presentHtml", false, null, true)).toEqual({ kind: "dispatch" });
  });

  // The worker gate stays the narrowest one: it is a security boundary, and this is a tidiness one.
  it("does not disturb a translation worker", () => {
    expect(names(offeredTools(true, PLUGINS, WORKER_TOOL, "render", true))).toEqual([SUBMIT_TRANSLATION_TOOL_NAME]);
    expect(routeToolCall(SUBMIT_TRANSLATION_TOOL_NAME, true, "render", true)).toEqual({ kind: "submit-translation" });
  });
});

// A spawnBackgroundChat caller can limit the session to some groups (#3033). The limit is the
// SESSION's, so it holds on whichever url the session reaches — the all-tools one included, since a
// session id in a url is not a credential.
describe("a session limited to some tool groups", () => {
  it("is offered only those groups' tools on the all-tools url, and no ungrouped tool", () => {
    expect(names(offeredTools(false, PLUGINS, WORKER_TOOL, null, false, ["render"]))).toEqual(["presentHtml"]);
    expect(names(offeredTools(false, PLUGINS, WORKER_TOOL, null, false, ["render", "data"]))).toEqual(["manageCollection", "presentHtml"]);
  });

  it("is offered nothing anywhere when limited to no group", () => {
    expect(names(offeredTools(false, PLUGINS, WORKER_TOOL, null, false, []))).toEqual([]);
    expect(names(offeredTools(false, PLUGINS, WORKER_TOOL, "render", false, []))).toEqual([]);
  });

  it("is offered a group url's tools only when that group is in the limit", () => {
    expect(names(offeredTools(false, PLUGINS, WORKER_TOOL, "render", false, ["render"]))).toEqual(["presentHtml"]);
    expect(names(offeredTools(false, PLUGINS, WORKER_TOOL, "data", false, ["render"]))).toEqual([]);
  });

  it("refuses a tool outside the limit on every url, and the ungrouped spawn tool above all", () => {
    for (const group of [null, "data", "render"] as const) {
      expect(routeToolCall("manageCollection", false, group, false, ["render"]).kind).toBe("refused");
      expect(routeToolCall("spawnBackgroundChat", false, group, false, ["render"]).kind).toBe("refused");
    }
  });

  it("dispatches a tool inside the limit on the urls that serve it", () => {
    expect(routeToolCall("presentHtml", false, null, false, ["render"])).toEqual({ kind: "dispatch" });
    expect(routeToolCall("presentHtml", false, "render", false, ["render"])).toEqual({ kind: "dispatch" });
  });

  // null is "never limited", and must be indistinguishable from leaving the argument out.
  it("changes nothing when the session was never limited", () => {
    expect(offeredTools(false, PLUGINS, WORKER_TOOL, null, false, null)).toEqual(offeredTools(false, PLUGINS, WORKER_TOOL));
    expect(routeToolCall("spawnBackgroundChat", false, null, false, null)).toEqual({ kind: "dispatch" });
  });

  it("does not disturb a translation worker", () => {
    expect(names(offeredTools(true, PLUGINS, WORKER_TOOL, null, false, []))).toEqual([SUBMIT_TRANSLATION_TOOL_NAME]);
    expect(routeToolCall(SUBMIT_TRANSLATION_TOOL_NAME, true, null, false, [])).toEqual({ kind: "submit-translation" });
  });
});

describe("groupsWithin", () => {
  it("keeps every group for a session that was never limited", () => {
    expect(groupsWithin(["render", "data"], null)).toEqual(["render", "data"]);
  });

  it("keeps only the groups inside the limit", () => {
    expect(groupsWithin(["render", "data", "media"], ["data"])).toEqual(["data"]);
    expect(groupsWithin(["render"], [])).toEqual([]);
  });
});

// A group url handed only because the group is always on (#3858) withholds the tools named for it.
describe("the always-on withheld tools", () => {
  const BREP: PluginToolDefinition[] = [
    { name: "presentBrep", description: "solid" },
    { name: "presentChart", description: "chart" },
  ];

  it("leaves a withheld tool out of the offer and refuses it by name", () => {
    expect(names(offeredTools(false, withoutWithheld(BREP, ["presentBrep"]), WORKER_TOOL, "render"))).toEqual(["presentChart"]);
    const route = routeToolCall("presentBrep", false, "render", false, null, ["presentBrep"]);
    expect(route.kind).toBe("refused");
    expect(route.kind === "refused" && route.message).toContain('switch the "render" tool group on');
    expect(routeToolCall("presentChart", false, "render", false, null, ["presentBrep"])).toEqual({ kind: "dispatch" });
  });

  it("serves the whole group when nothing is withheld", () => {
    expect(names(offeredTools(false, BREP, WORKER_TOOL, "render"))).toEqual(["presentBrep", "presentChart"]);
    expect(routeToolCall("presentBrep", false, "render")).toEqual({ kind: "dispatch" });
  });
});

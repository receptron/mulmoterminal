import { describe, it, expect } from "vitest";
import { appEntriesFrom } from "../../../src/utils/appEntries";

describe("appEntriesFrom", () => {
  it("lists grouped apps in group order with the first sentence, leaving out what a call refuses", () => {
    const entries = appEntriesFrom([
      { toolName: "generateImage", group: "media", description: "Make an image. More text." },
      { toolName: "presentChart", group: "render", description: "A chart v1.2 of data." },
      { toolName: "spawnBackgroundChat", group: null },
      { toolName: "manageSharedApp", group: "data" },
      { toolName: "noGroupField" },
      { group: "render" },
      "x",
      null,
    ]);
    expect(entries).toEqual([
      { name: "presentChart", group: "render", summary: "A chart v1.2 of data." },
      { name: "generateImage", group: "media", summary: "Make an image." },
    ]);
  });

  it("gives an empty summary to an app with no description", () => {
    expect(appEntriesFrom([{ toolName: "a", group: "render" }])).toEqual([{ name: "a", group: "render", summary: "" }]);
  });

  // #3838: the file tree's "Open in <app>" reads this. A broken declaration costs the menu entry only.
  it("carries an app's declaration of the files it opens, and drops one that does not read", () => {
    const opensFiles = { extensions: [".jpg"], pathArgument: "imagePath", arguments: { adjustments: {} } };
    expect(appEntriesFrom([{ toolName: "retouchPhoto", group: "render", opensFiles }])).toEqual([
      { name: "retouchPhoto", group: "render", summary: "", opensFiles },
    ]);
    expect(appEntriesFrom([{ toolName: "retouchPhoto", group: "render", opensFiles: { extensions: "jpg" } }])).toEqual([
      { name: "retouchPhoto", group: "render", summary: "" },
    ]);
  });
});

// @vitest-environment node
import { describe, it, expect } from "vitest";
import { runtimePluginAssetContentType, runtimePluginAssetRequest } from "../../../server/routes/runtimePluginAssetRequest";

describe("runtimePluginAssetRequest", () => {
  it("decodes a scoped package and joins the file path, however Express split it", () => {
    const expected = { pkg: "@gui-chat-plugin/weather", version: "2.1.0", subPath: "dist/vue.js" };
    expect(runtimePluginAssetRequest({ pkg: "%40gui-chat-plugin%2Fweather", version: "2.1.0", splat: ["dist", "vue.js"] })).toEqual(expected);
    expect(runtimePluginAssetRequest({ pkg: "%40gui-chat-plugin%2Fweather", version: "2.1.0", splat: "dist/vue.js" })).toEqual(expected);
  });

  it("refuses a request that names no file", () => {
    expect(runtimePluginAssetRequest({ pkg: "p", version: "1", splat: [] })).toBeNull();
    expect(runtimePluginAssetRequest({ pkg: "p", version: "1" })).toBeNull();
    expect(runtimePluginAssetRequest({ pkg: "p", version: "1", splat: "" })).toBeNull();
  });

  it("refuses malformed parameters", () => {
    expect(runtimePluginAssetRequest({ pkg: "%E0%A4%A", version: "1", splat: "a.js" })).toBeNull();
    expect(runtimePluginAssetRequest({ pkg: "p", version: "%", splat: "a.js" })).toBeNull();
    expect(runtimePluginAssetRequest({ pkg: 1, version: "1", splat: "a.js" })).toBeNull();
    expect(runtimePluginAssetRequest({ pkg: "p", version: undefined, splat: "a.js" })).toBeNull();
    expect(runtimePluginAssetRequest({ pkg: "p", version: "1", splat: ["a", 3] })).toBeNull();
    expect(runtimePluginAssetRequest({ pkg: "p", version: "1", splat: { a: 1 } })).toBeNull();
  });

  // Not the place containment is decided: the route opens the file only inside the plugin's
  // extracted directory, so a traversal is passed through here and refused there.
  it("passes a traversal through unchanged for the route's containment to refuse", () => {
    expect(runtimePluginAssetRequest({ pkg: "p", version: "1", splat: ["..", "..", "etc", "passwd"] })?.subPath).toBe("../../etc/passwd");
  });
});

describe("runtimePluginAssetContentType", () => {
  it("serves a View's module and stylesheet as what they are", () => {
    expect(runtimePluginAssetContentType(".js")).toBe("application/javascript; charset=utf-8");
    expect(runtimePluginAssetContentType(".CSS")).toBe("text/css; charset=utf-8");
    expect(runtimePluginAssetContentType(".woff2")).toBe("font/woff2");
  });

  it("serves anything else as bytes", () => {
    for (const extension of ["", ".exe", ".ts", "constructor", "__proto__"]) {
      expect(runtimePluginAssetContentType(extension), extension).toBe("application/octet-stream");
    }
  });
});

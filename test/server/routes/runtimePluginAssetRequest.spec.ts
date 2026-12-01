// @vitest-environment node
import { describe, it, expect } from "vitest";
import { runtimePluginAssetContentType, runtimePluginAssetRequest } from "../../../server/routes/runtimePluginAssetRequest";

describe("runtimePluginAssetRequest", () => {
  it("decodes a scoped package and joins the file path, however Express split it", () => {
    const expected = { pkg: "@gui-chat-plugin/weather", version: "2.1.0", contentKey: null, subPath: "dist/vue.js" };
    expect(runtimePluginAssetRequest({ pkg: "%40gui-chat-plugin%2Fweather", version: "2.1.0", splat: ["dist", "vue.js"] })).toEqual(expected);
    expect(runtimePluginAssetRequest({ pkg: "%40gui-chat-plugin%2Fweather", version: "2.1.0", splat: "dist/vue.js" })).toEqual(expected);
  });

  it("reads a leading @<sha256> segment as the content key, so chunks under it carry it too", () => {
    const key = "a".repeat(64);
    expect(runtimePluginAssetRequest({ pkg: "p", version: "1", splat: [`@${key}`, "dist", "chunk-x.js"] })).toEqual({
      pkg: "p",
      version: "1",
      contentKey: key,
      subPath: "dist/chunk-x.js",
    });
    expect(runtimePluginAssetRequest({ pkg: "p", version: "1", splat: `@${key}/dist/vue.js` })?.contentKey).toBe(key);
    expect(runtimePluginAssetRequest({ pkg: "p", version: "1", splat: [`@${key}`] })).toBeNull();
  });

  it("treats anything that is not exactly @ and 64 lowercase hex as an ordinary path", () => {
    for (const segment of ["@abc", `@${"A".repeat(64)}`, `@${"a".repeat(63)}`, `@${"a".repeat(65)}`, `x${"a".repeat(64)}`]) {
      expect(runtimePluginAssetRequest({ pkg: "p", version: "1", splat: [segment, "vue.js"] }), segment).toMatchObject({
        contentKey: null,
        subPath: `${segment}/vue.js`,
      });
    }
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

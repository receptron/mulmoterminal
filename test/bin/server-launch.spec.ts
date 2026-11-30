// @vitest-environment node
// A checkout runs its TypeScript through tsx; the published package, which ships no TypeScript,
// runs build/ under plain Node.
import { describe, it, expect } from "vitest";
import path from "node:path";
import { serverLaunch } from "../../bin/server-launch.js";

const PKG = path.resolve("/pkg");
const SOURCE_ENTRY = path.join(PKG, "server", "index.ts");
const checkout = (file: string): boolean => file === SOURCE_ENTRY;
const npmPackage = (): boolean => false;

describe("serverLaunch", () => {
  it("runs a checkout's TypeScript through tsx", () => {
    const launch = serverLaunch(PKG, checkout);
    expect(launch.fromSource).toBe(true);
    expect(launch.loaderArgs).toEqual(["--import", "tsx"]);
    expect(launch.script("index")).toBe(SOURCE_ENTRY);
    expect(launch.script("cli-init")).toBe(path.join(PKG, "server", "cli-init.ts"));
  });

  it("runs the package's build/ under plain Node", () => {
    const launch = serverLaunch(PKG, npmPackage);
    expect(launch.fromSource).toBe(false);
    expect(launch.loaderArgs).toEqual([]);
    expect(launch.script("index")).toBe(path.join(PKG, "build", "server", "index.js"));
    expect(launch.script("cli-google")).toBe(path.join(PKG, "build", "server", "cli-google.js"));
  });

  it("decides by the server entry alone, so a built checkout still runs its source", () => {
    const builtCheckout = (file: string): boolean => file === SOURCE_ENTRY || file === path.join(PKG, "build", "server", "index.js");
    expect(serverLaunch(PKG, builtCheckout).fromSource).toBe(true);
  });

  it("asks about the source entry inside the given package only", () => {
    const asked: string[] = [];
    serverLaunch(PKG, (file) => (asked.push(file), false));
    expect(asked).toEqual([SOURCE_ENTRY]);
  });
});

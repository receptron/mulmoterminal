// @vitest-environment node
import { describe, it, expect } from "vitest";
import { libreOfficeCandidates } from "../../../server/office/libreOfficeCandidates";

const MAC_APP = "/Applications/LibreOffice.app/Contents/MacOS/soffice";

describe("libreOfficeCandidates", () => {
  it("tries soffice then libreoffice in each PATH directory, in PATH's order", () => {
    expect(libreOfficeCandidates("/opt/homebrew/bin:/usr/bin", "linux")).toEqual([
      "/opt/homebrew/bin/soffice",
      "/opt/homebrew/bin/libreoffice",
      "/usr/bin/soffice",
      "/usr/bin/libreoffice",
    ]);
  });

  it("adds the macOS app's own binary last, on macOS only", () => {
    expect(libreOfficeCandidates("/usr/bin", "darwin").at(-1)).toBe(MAC_APP);
    expect(libreOfficeCandidates("/usr/bin", "linux")).not.toContain(MAC_APP);
  });

  it.each([
    ["no PATH", undefined],
    ["an empty PATH", ""],
    ["a PATH of separators", ":::"],
  ])("offers nothing from %s", (_label, pathEnv) => {
    expect(libreOfficeCandidates(pathEnv, "linux")).toEqual([]);
    expect(libreOfficeCandidates(pathEnv, "darwin")).toEqual([MAC_APP]);
  });

  it("splits a Windows PATH on semicolons", () => {
    expect(libreOfficeCandidates("C:\\a;C:\\b", "win32")).toHaveLength(4);
  });
});

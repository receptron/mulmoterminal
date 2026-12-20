// @vitest-environment node
import { describe, it, expect } from "vitest";
import { libreOfficeCandidates } from "../../../server/office/libreOfficeCandidates";

const MAC_APP = "/Applications/LibreOffice.app/Contents/MacOS/soffice";

describe("libreOfficeCandidates on macOS and Linux", () => {
  it("tries soffice then libreoffice in each PATH directory, in PATH's order", () => {
    expect(libreOfficeCandidates({ PATH: "/opt/homebrew/bin:/usr/bin" }, "linux")).toEqual([
      "/opt/homebrew/bin/soffice",
      "/opt/homebrew/bin/libreoffice",
      "/usr/bin/soffice",
      "/usr/bin/libreoffice",
    ]);
  });

  it("adds the macOS app's own binary last, on macOS only", () => {
    expect(libreOfficeCandidates({ PATH: "/usr/bin" }, "darwin").at(-1)).toBe(MAC_APP);
    expect(libreOfficeCandidates({ PATH: "/usr/bin" }, "linux")).not.toContain(MAC_APP);
  });

  it("skips a relative or empty PATH entry, which would be read against the server's own directory", () => {
    expect(libreOfficeCandidates({ PATH: "tools:.::/usr/bin" }, "linux")).toEqual(["/usr/bin/soffice", "/usr/bin/libreoffice"]);
  });

  it.each([
    ["no PATH", undefined],
    ["an empty PATH", ""],
    ["a PATH of separators", ":::"],
  ])("offers nothing from %s but the macOS app", (_label, pathEnv) => {
    expect(libreOfficeCandidates({ PATH: pathEnv }, "linux")).toEqual([]);
    expect(libreOfficeCandidates({ PATH: pathEnv }, "darwin")).toEqual([MAC_APP]);
  });
});

describe("libreOfficeCandidates on Windows", () => {
  it("tries soffice.exe and soffice.com in each PATH directory, quotes stripped, then the install folder", () => {
    expect(libreOfficeCandidates({ PATH: 'C:\\bin;"C:\\Program Files\\Tools"' }, "win32")).toEqual([
      "C:\\bin\\soffice.exe",
      "C:\\bin\\soffice.com",
      "C:\\Program Files\\Tools\\soffice.exe",
      "C:\\Program Files\\Tools\\soffice.com",
      "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
    ]);
  });

  it("skips a relative, drive-relative or quoted relative PATH entry", () => {
    expect(libreOfficeCandidates({ PATH: '.;tools;"rel dir";C:bin;C:\\bin' }, "win32")).toEqual([
      "C:\\bin\\soffice.exe",
      "C:\\bin\\soffice.com",
      "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
    ]);
  });

  it.each([
    ["empty", ""],
    ["relative", "Apps"],
  ])("falls back to C:\\Program Files when %ProgramFiles% is %s", (_label, programFiles) => {
    expect(libreOfficeCandidates({ ProgramFiles: programFiles }, "win32")).toEqual(["C:\\Program Files\\LibreOffice\\program\\soffice.exe"]);
  });

  it("looks for the install folder under %ProgramFiles% when it is set", () => {
    expect(libreOfficeCandidates({ ProgramFiles: "D:\\Apps" }, "win32")).toEqual(["D:\\Apps\\LibreOffice\\program\\soffice.exe"]);
  });
});

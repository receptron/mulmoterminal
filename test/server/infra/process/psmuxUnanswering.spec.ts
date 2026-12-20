// @vitest-environment node
import { describe, it, expect } from "vitest";
import path from "node:path";
import { psmuxDataDir, psmuxPidFile, psmuxServerPid, psmuxSessionAnswered } from "../../../../server/infra/process/psmuxUnanswering";

describe("psmuxSessionAnswered", () => {
  it.each([
    [{ status: 0, stdout: "mt-a\n" }, true],
    [{ status: 0, stdout: "  mt-a  " }, true],
    [{ status: 0, stdout: "" }, false],
    [{ status: 0, stdout: "\n" }, false],
    [{ status: 0, stdout: "mt-b\n" }, false],
    [{ status: 0, stdout: "ERROR: Invalid session key\n" }, false],
    [{ status: 1, stdout: "mt-a\n" }, false],
    [{ status: null, stdout: "" }, false],
  ])("%o -> %s", (read, answered) => {
    expect(psmuxSessionAnswered(read, "mt-a")).toBe(answered);
  });
});

describe("psmuxServerPid", () => {
  it.each([
    ["1234:133790000000000000", 1234],
    ["1234", 1234],
    [" 1234:5 \r\n", 1234],
  ])("reads %j as %d", (contents, pid) => {
    expect(psmuxServerPid(contents)).toBe(pid);
  });

  it.each(["", ":", "0", "0:5", "-4", "12a", "12:ab", "1:2:3", "1.5", "99999999999999999999", "pid:5"])("refuses %j", (contents) => {
    expect(psmuxServerPid(contents)).toBeNull();
  });
});

describe("psmuxDataDir and psmuxPidFile", () => {
  it("uses PSMUX_DATA_DIR when set, else .psmux under the home directory", () => {
    expect(psmuxDataDir(path.win32, { PSMUX_DATA_DIR: "D:\\psx" }, "C:\\Users\\u")).toBe("D:\\psx");
    expect(psmuxDataDir(path.win32, { PSMUX_DATA_DIR: "  " }, "C:\\Users\\u")).toBe("C:\\Users\\u\\.psmux");
    expect(psmuxDataDir(path.win32, {}, "C:\\Users\\u")).toBe("C:\\Users\\u\\.psmux");
  });

  it("names the file psmux's server keeps under a -L name", () => {
    expect(psmuxPidFile(path.win32, "C:\\Users\\u\\.psmux", "mulmoterminal", "mt-a")).toBe("C:\\Users\\u\\.psmux\\mulmoterminal__mt-a.pid");
    expect(psmuxPidFile(path.posix, "/h/.psmux", "mulmoterminal-ab12", "mt-a")).toBe("/h/.psmux/mulmoterminal-ab12__mt-a.pid");
  });
});

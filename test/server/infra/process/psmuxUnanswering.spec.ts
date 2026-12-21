// @vitest-environment node
import { describe, it, expect } from "vitest";
import path from "node:path";
import {
  psmuxDataDir,
  psmuxPidFile,
  psmuxPidRecord,
  psmuxReadVerdict,
  sameCreationTime,
  type PsmuxRead,
} from "../../../../server/infra/process/psmuxUnanswering";

const read = (status: number | null, stdout: string, stderr = ""): PsmuxRead => ({ status, stdout, stderr });

describe("psmuxReadVerdict", () => {
  it.each([
    [read(0, "mt-a\n"), "answered"],
    [read(0, "  mt-a  "), "answered"],
    [read(0, ""), "silent"],
    [read(0, "\r\n"), "silent"],
    [read(1, "", "psmux: no reply from server for 'display-message' (the connection closed before the reply arrived)"), "silent"],
    [read(1, "", "Error: Custom { kind: UnexpectedEof, error: \"no reply from server for 'display-message'\" }"), "silent"],
    // An answer, even a wrong or failing one, is not silence.
    [read(0, "mt-b\n"), "unknown"],
    [read(0, "ERROR: Invalid session key\n"), "unknown"],
    [read(0, "", "invalid session"), "unknown"],
    [read(1, "", "psmux: can't find session: mt-a"), "unknown"],
    [read(1, "mt-a\n"), "unknown"],
    [read(1, "partial", "no reply from server"), "unknown"],
    // A timeout's wording is the OS's, and a connect that timed out never reached a server.
    [read(1, "", "connect timed out"), "unknown"],
    [read(1, "", 'Error: Os { code: 10060, kind: TimedOut, message: "A connection attempt failed" }'), "unknown"],
    // Our own client giving up, or failing to start, says nothing about the server.
    [{ ...read(1, "", "no reply from server"), timedOut: true }, "unknown"],
    [{ ...read(0, ""), timedOut: true }, "unknown"],
    [read(1, "", "Command failed: tmux -L mulmoterminal display-message"), "unknown"],
    [read(1, "", ""), "unknown"],
    [read(null, "", "no reply from server"), "unknown"],
  ] satisfies [PsmuxRead, string][])("%o -> %s", (input, verdict) => {
    expect(psmuxReadVerdict(input, "mt-a")).toBe(verdict);
  });
});

describe("psmuxPidRecord", () => {
  it.each([
    ["1234:133790000000000000", { pid: 1234, creationTime: "133790000000000000" }],
    [" 1234:5 \r\n", { pid: 1234, creationTime: "5" }],
    ["4294967295:18446744073709551615", { pid: 4294967295, creationTime: "18446744073709551615" }],
  ])("reads %j", (contents, record) => {
    expect(psmuxPidRecord(contents)).toEqual(record);
  });

  // A bare pid carries no creation time to check, so nothing it names is ended.
  it.each(["", ":", "1234", "1234:", ":5", "0:5", "1234:0", "-4:5", "12a:5", "12:ab", "1:2:3", "1.5:2", "4294967296:5", "99999999999999999999:5"])(
    "refuses %j",
    (contents) => {
      expect(psmuxPidRecord(contents)).toBeNull();
    },
  );
});

describe("sameCreationTime", () => {
  it.each([
    ["133790000000000000", "133790000000000000\r\n", true],
    ["18446744073709551615", "18446744073709551615", true],
    ["5", "05", true],
    ["133790000000000000", "133790000000000001", false],
    ["133790000000000000", "", false],
    ["133790000000000000", null, false],
    ["133790000000000000", "Get-Process : Cannot find a process", false],
    ["", "", false],
  ])("%j vs %j -> %s", (recorded, reported, same) => {
    expect(sameCreationTime(recorded, reported)).toBe(same);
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

  it.each([
    ["mulmoterminal", "x/../../other"],
    ["mulmoterminal", "..\\other"],
    ["mulmoterminal", ""],
    ["../m", "mt-a"],
    ["m t", "mt-a"],
  ])("refuses a name that could leave the data directory (%j, %j)", (socket, session) => {
    expect(psmuxPidFile(path.win32, "C:\\data", socket, session)).toBeNull();
  });
});

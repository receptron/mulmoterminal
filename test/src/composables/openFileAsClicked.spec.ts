// A path opened from outside the terminal (the Outputs menu #4052, a conversation link #4033) goes
// where the same path clicked in the terminal goes: the pane first, then the click's own fallback.
import { describe, it, expect, vi, beforeEach } from "vitest";

const calls: string[] = [];
const at = (location: unknown): string => (location ? " at " + JSON.stringify(location) : "");
const paneAnswer = { value: true };
vi.mock("../../../src/composables/filesPaneOpener", () => ({
  tryOpenInPane: (filePath: string, cwd: string, location: unknown, newTab: boolean, session: string | null, host: string | null) => {
    calls.push(`pane ${filePath} ${cwd} ${String(newTab)} ${String(session)}${at(location)}${host ? " on " + host : ""}`);
    return paneAnswer.value;
  },
  openOutsideFile: (absPath: string) => calls.push(`outside ${absPath}`),
}));
vi.mock("../../../src/composables/useFilesView", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  filesGotoFile: (cwd: string | null, filePath: string, location?: unknown) => calls.push(`files ${String(cwd)} ${filePath}${at(location)}`),
}));

const { openFileAsClicked } = await import("../../../src/composables/openFileAsClicked");

beforeEach(() => {
  calls.length = 0;
  paneAnswer.value = true;
});

describe("openFileAsClicked", () => {
  it("opens in the pane for the cell's session when the pane takes it, and nowhere else", () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    openFileAsClicked("/p/out/a.mp4", "/p", { session: "s-1" });
    expect(calls).toEqual(["pane /p/out/a.mp4 /p false s-1"]);
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("falls back to the Files view for a file under the cell that a tab cannot display", () => {
    paneAnswer.value = false;
    openFileAsClicked("/p/out/data.bin", "/p", { session: "s-1" });
    expect(calls.at(-1)).toBe("files /p out/data.bin");
  });

  it("falls back to a tab for a file under the cell that a tab displays", () => {
    paneAnswer.value = false;
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    openFileAsClicked("/p/out/clip.mp4", "/p", { session: "s-1" });
    expect(open).toHaveBeenCalledTimes(1);
    expect(String(open.mock.calls[0]?.[0])).toContain("clip.mp4");
    open.mockRestore();
  });

  it("falls back to a one-file tab for a file outside the cell", () => {
    paneAnswer.value = false;
    openFileAsClicked("/tmp/renders/a.mp4", "/p", { session: null });
    expect(calls.at(-1)).toBe("outside /tmp/renders/a.mp4");
  });

  it("hands the pane the place in the file and a new-tab ask, and the Files view the place too", () => {
    openFileAsClicked("src/a.ts", "/p", { session: "s-1", location: { line: 12, col: 5 }, newTab: true });
    expect(calls).toEqual(['pane src/a.ts /p true s-1 at {"line":12,"col":5}']);
    paneAnswer.value = false;
    openFileAsClicked("src/a.ts", "/p", { session: "s-1", location: { line: 12, col: null } });
    expect(calls.at(-1)).toBe('files /p src/a.ts at {"line":12,"col":null}');
  });

  // A remote cell's terminal links only under its directory, and its fallback reads this machine's
  // disk, so nothing past the pane runs.
  it("asks the remote host's pane for a path under the cell, and opens nothing else for that cell", () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    openFileAsClicked("out/a.mp4", "/p", { session: "s-1", host: "box" });
    expect(calls).toEqual(["pane out/a.mp4 /p false s-1 on box"]);
    paneAnswer.value = false;
    openFileAsClicked("out/a.mp4", "/p", { session: "s-1", host: "box" });
    openFileAsClicked("/etc/hosts", "/p", { session: "s-1", host: "box" });
    expect(calls).toHaveLength(2);
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });
});

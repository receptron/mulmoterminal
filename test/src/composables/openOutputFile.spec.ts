// A file picked from the Outputs menu (#4052) goes where the same path clicked in the terminal goes:
// the pane first, then the click's own fallback.
import { describe, it, expect, vi, beforeEach } from "vitest";

const calls: string[] = [];
const paneAnswer = { value: true };
vi.mock("../../../src/composables/filesPaneOpener", () => ({
  tryOpenInPane: (filePath: string, cwd: string, _location: unknown, newTab: boolean, session: string | null) => {
    calls.push(`pane ${filePath} ${cwd} ${String(newTab)} ${String(session)}`);
    return paneAnswer.value;
  },
  openOutsideFile: (absPath: string) => calls.push(`outside ${absPath}`),
}));
vi.mock("../../../src/composables/useFilesView", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  filesGotoFile: (cwd: string | null, filePath: string) => calls.push(`files ${String(cwd)} ${filePath}`),
}));

const { openOutputFile } = await import("../../../src/composables/openOutputFile");

beforeEach(() => {
  calls.length = 0;
  paneAnswer.value = true;
});

describe("openOutputFile", () => {
  it("opens in the pane for the cell's session when the pane takes it, and nowhere else", () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    openOutputFile("/p/out/a.mp4", "/p", "s-1");
    expect(calls).toEqual(["pane /p/out/a.mp4 /p false s-1"]);
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("falls back to the Files view for a file under the cell that a tab cannot display", () => {
    paneAnswer.value = false;
    openOutputFile("/p/out/data.bin", "/p", "s-1");
    expect(calls.at(-1)).toBe("files /p out/data.bin");
  });

  it("falls back to a tab for a file under the cell that a tab displays", () => {
    paneAnswer.value = false;
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    openOutputFile("/p/out/clip.mp4", "/p", "s-1");
    expect(open).toHaveBeenCalledTimes(1);
    expect(String(open.mock.calls[0]?.[0])).toContain("clip.mp4");
    open.mockRestore();
  });

  it("falls back to a one-file tab for a file outside the cell", () => {
    paneAnswer.value = false;
    openOutputFile("/tmp/renders/a.mp4", "/p", null);
    expect(calls.at(-1)).toBe("outside /tmp/renders/a.mp4");
  });
});

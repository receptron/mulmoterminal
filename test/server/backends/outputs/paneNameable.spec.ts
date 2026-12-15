// @vitest-environment node
// Which listed paths the right pane opens as exactly that file (#4052).
import { describe, it, expect } from "vitest";
import { paneNamesExactly } from "../../../../server/backends/outputs/paneNameable";

describe("paneNamesExactly", () => {
  it("keeps an ordinary path on either platform", () => {
    expect(paneNamesExactly("/work/out/clip.mp4", false)).toBe(true);
    expect(paneNamesExactly("C:\\work\\out\\clip.mp4", true)).toBe(true);
  });

  it("refuses a backslash in a POSIX name, which the pane would read as a folder", () => {
    expect(paneNamesExactly("/work/out/draft\\page.html", false)).toBe(false);
    expect(paneNamesExactly("/work/out\\x/page.html", false)).toBe(false);
  });

  it("refuses a name shaped like a drive below the top, which the pane would read as that drive", () => {
    expect(paneNamesExactly("/project/C:/clip.mp4", false)).toBe(false);
    expect(paneNamesExactly("/project/out/C:", false)).toBe(false);
    expect(paneNamesExactly("/project/C:x/clip.mp4", false)).toBe(true);
    expect(paneNamesExactly("/project/AB:/clip.mp4", false)).toBe(true);
    expect(paneNamesExactly("C:\\work\\clip.mp4", true)).toBe(true);
  });

  it("refuses a folder named `~`, which the pane would read as home", () => {
    expect(paneNamesExactly("/work/~/page.html", false)).toBe(false);
    expect(paneNamesExactly("C:\\work\\~\\page.html", true)).toBe(false);
    expect(paneNamesExactly("/work/~x/page.html", false)).toBe(true);
  });

  it("refuses a network path and a Windows device name", () => {
    expect(paneNamesExactly("\\\\server\\share\\a.mp4", true)).toBe(false);
    expect(paneNamesExactly("C:\\out\\CON.txt", true)).toBe(false);
    expect(paneNamesExactly("/out/CON.txt", false)).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { NEUTRAL_ADJUSTMENTS } from "../../../plugins/retouchPhoto/adjustments";
import { changedInGroup, countChanged, formatGeometryValue, isResetKey, pathParts } from "../../../plugins/retouchPhoto/cardDisplay";
import { NEUTRAL_GEOMETRY } from "../../../plugins/retouchPhoto/geometry";

describe("pathParts", () => {
  it.each([
    ["/Users/me/Pictures/a.jpg", "/Users/me/Pictures/", "a.jpg"],
    ["~/Desktop/thumb.png", "~/Desktop/", "thumb.png"],
    ["C:\\Users\\me\\a.jpg", "C:\\Users\\me\\", "a.jpg"],
    ["C:/mixed\\dir/b.webp", "C:/mixed\\dir/", "b.webp"],
    ["/a.jpg", "/", "a.jpg"],
    ["a.jpg", "", "a.jpg"],
    ["/p/", "/p/", ""],
    ["", "", ""],
  ])("cuts %j into %j and %j", (filePath, folder, name) => {
    expect(pathParts(filePath)).toEqual({ folder, name });
  });

  it("loses no character: the two parts put back together are the path", () => {
    ["/x/y z/é.jpg", "~/a", "\\\\server\\share\\c.png", "//double//slash.jpg"].forEach((filePath) => {
      const { folder, name } = pathParts(filePath);
      expect(folder + name).toBe(filePath);
      expect(name).not.toMatch(/[\\/]/);
    });
  });
});

describe("countChanged", () => {
  const neutral = { a: 0, b: 0, c: 50 };

  it("counts only the names away from neutral", () => {
    expect(countChanged(["a", "b", "c"], { a: 0, b: 0, c: 50 }, neutral)).toBe(0);
    expect(countChanged(["a", "b", "c"], { a: 0.5, b: 0, c: 49 }, neutral)).toBe(2);
  });

  it("looks only at the names it is given", () => {
    const othersMoved = { a: 0, b: 3, c: 1 };
    expect(countChanged(["a"], othersMoved, neutral)).toBe(0);
    expect(countChanged([], othersMoved, neutral)).toBe(0);
  });

  it("treats a negative change and -0 the way the sliders do", () => {
    const negative = { a: -1, b: 0, c: 50 };
    const negativeZero = { a: -0, b: 0, c: 50 };
    expect(countChanged(["a"], negative, neutral)).toBe(1);
    expect(countChanged(["a"], negativeZero, neutral)).toBe(0);
  });
});

describe("changedInGroup", () => {
  it("counts each group's own sliders, and the orientation sliders for geometry", () => {
    const adjustments = { ...NEUTRAL_ADJUSTMENTS, exposure: 1, contrast: -5, saturation: 10, vignette: 20 };
    const geometry = { ...NEUTRAL_GEOMETRY, straighten: 2, perspectiveVertical: 10, rotate: 90 as const, flipHorizontal: true };
    expect(changedInGroup("light", adjustments, geometry)).toBe(2);
    expect(changedInGroup("colour", adjustments, geometry)).toBe(1);
    expect(changedInGroup("detail", adjustments, geometry)).toBe(0);
    expect(changedInGroup("effects", adjustments, geometry)).toBe(1);
    expect(changedInGroup("geometry", adjustments, geometry)).toBe(2);
  });

  it("counts nothing on neutral values", () => {
    (["light", "colour", "detail", "effects", "geometry"] as const).forEach((group) =>
      expect(changedInGroup(group, NEUTRAL_ADJUSTMENTS, NEUTRAL_GEOMETRY)).toBe(0),
    );
  });
});

describe("isResetKey", () => {
  const press = (key: string, held: Partial<Record<"altKey" | "ctrlKey" | "metaKey" | "shiftKey", boolean>> = {}) => ({
    key,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...held,
  });

  it("takes Delete and Backspace alone", () => {
    expect(isResetKey(press("Delete"))).toBe(true);
    expect(isResetKey(press("Backspace"))).toBe(true);
  });

  it("leaves every other key, and either key with a modifier, to the slider and the app", () => {
    ["ArrowLeft", "Home", "Enter", " ", "d", "Escape", ""].forEach((key) => expect(isResetKey(press(key))).toBe(false));
    (["altKey", "ctrlKey", "metaKey", "shiftKey"] as const).forEach((modifier) => {
      expect(isResetKey(press("Delete", { [modifier]: true }))).toBe(false);
      expect(isResetKey(press("Backspace", { [modifier]: true }))).toBe(false);
    });
  });
});

describe("formatGeometryValue", () => {
  it("shows the angle to one decimal with a degree sign, and perspective as a plain number", () => {
    expect(formatGeometryValue("straighten", -3)).toBe("-3.0°");
    expect(formatGeometryValue("straighten", 2.25)).toBe("2.3°");
    expect(formatGeometryValue("perspectiveVertical", 12)).toBe("12");
    expect(formatGeometryValue("perspectiveHorizontal", -7)).toBe("-7");
  });
});

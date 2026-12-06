import { describe, it, expect } from "vitest";
import { givesBackEnlargement, keptPaneEnlargement } from "../../../src/components/paneEnlargement";

describe("keptPaneEnlargement", () => {
  it("keeps the mark while the marked cell is the enlarged one", () => {
    expect(keptPaneEnlargement(3, 3)).toBe(3);
  });

  it("drops it for good when the zoom collapses or moves to another cell", () => {
    expect(keptPaneEnlargement(3, null)).toBeNull();
    expect(keptPaneEnlargement(3, 4)).toBeNull();
  });

  it("never invents a mark", () => {
    expect(keptPaneEnlargement(null, 3)).toBeNull();
    expect(keptPaneEnlargement(null, null)).toBeNull();
  });

  it("treats cell 0 as a cell, not as nothing", () => {
    expect(keptPaneEnlargement(0, 0)).toBe(0);
    expect(keptPaneEnlargement(0, null)).toBeNull();
  });
});

describe("givesBackEnlargement", () => {
  const closed = { enlargedForPane: 3, expandedUid: 3, paneShown: false, checkShown: false };

  it("gives it back once nothing the enlargement was made for is on screen", () => {
    expect(givesBackEnlargement(closed)).toBe(true);
    expect(givesBackEnlargement({ ...closed, enlargedForPane: 0, expandedUid: 0 })).toBe(true);
  });

  it("keeps it while a pane or the checklist still shows", () => {
    expect(givesBackEnlargement({ ...closed, paneShown: true })).toBe(false);
    expect(givesBackEnlargement({ ...closed, checkShown: true })).toBe(false);
  });

  it("keeps an enlargement the pane did not make, or a zoom that has moved", () => {
    expect(givesBackEnlargement({ ...closed, enlargedForPane: null })).toBe(false);
    expect(givesBackEnlargement({ ...closed, expandedUid: 4 })).toBe(false);
    expect(givesBackEnlargement({ ...closed, expandedUid: null })).toBe(false);
  });
});

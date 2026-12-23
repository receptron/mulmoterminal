// Who may take the keyboard when the list of hosts answers (#4239); GridViewLateRemote.spec.ts has it in the mounted grid.
import { describe, expect, it } from "vitest";
import { heldLateArrivals } from "../../../src/composables/lateRemoteFocus";

const [A, B, LOCAL] = [1, 2, 3];
const field = document.body.appendChild(document.createElement("input"));
const other = document.body.appendChild(document.createElement("input"));
const tile = document.body.appendChild(document.createElement("div"));
tile.dataset.uid = String(LOCAL);
const inTile = tile.appendChild(document.createElement("textarea"));
const went = (uid: number | null, owner: Element | null, settled = true) => ({ uid, owner, settled });

describe("the late arrivals that leave the keyboard alone", () => {
  it.each([
    { name: "none, when nothing has it", choice: null, zoomed: null, active: document.body, held: [] },
    { name: "none, when there is no active element", choice: null, zoomed: null, active: null, held: [] },
    { name: "all, when a tile has it and nothing was chosen", choice: null, zoomed: null, active: inTile, held: [A, B] },
    { name: "all, when a field has it and nothing was chosen", choice: null, zoomed: null, active: field, held: [A, B] },
    { name: "the others, when one was gone to and nothing moved since", choice: went(A, inTile), zoomed: null, active: inTile, held: [B] },
    { name: "the others, when one was gone to in this very patch", choice: went(A, null, false), zoomed: null, active: field, held: [B] },
    { name: "all, when a field was used after going to one", choice: went(A, inTile), zoomed: null, active: field, held: [A, B] },
    { name: "all, when a local one was gone to", choice: went(LOCAL, inTile), zoomed: null, active: inTile, held: [A, B] },
    { name: "none, on the button of a page turned to", choice: went(null, field), zoomed: null, active: field, held: [] },
    { name: "all, in a tile of a page turned to", choice: went(null, inTile), zoomed: null, active: inTile, held: [A, B] },
    { name: "all, in a field used after turning the page", choice: went(null, field), zoomed: null, active: other, held: [A, B] },
    { name: "the parked ones, when nothing has it and one is enlarged", choice: null, zoomed: B, active: null, held: [A] },
    { name: "all, when nothing has it and a local one is enlarged", choice: null, zoomed: LOCAL, active: null, held: [A, B] },
    { name: "the parked ones, though one of them was chosen before", choice: went(A, field), zoomed: B, active: null, held: [A] },
    { name: "all, when one is enlarged that the user did not go to", choice: went(A, field), zoomed: B, active: field, held: [A, B] },
  ])("$name", ({ choice, zoomed, active, held }) => {
    expect(heldLateArrivals([A, B], choice, zoomed, active)).toEqual(held);
  });
});

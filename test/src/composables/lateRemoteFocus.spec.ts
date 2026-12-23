// Who may take the keyboard when the list of hosts answers (#4239); GridViewLateRemote.spec.ts has it in the mounted grid.
import { describe, expect, it } from "vitest";
import { heldLateArrivals } from "../../../src/composables/lateRemoteFocus";

const [A, B, LOCAL] = [1, 2, 3];
const put = (html: string): Element => {
  const holder = document.body.appendChild(document.createElement("div"));
  holder.innerHTML = html;
  return holder.querySelector("[data-focused]") ?? holder;
};
const inTile = (uid: number, html: string): Element => put(`<div data-uid="${uid}">${html}</div>`);
const TERMINAL = '<textarea data-focused class="xterm-helper-textarea"></textarea>';
const FIELD = "<textarea data-focused></textarea>";
const BUTTON = "<button data-focused></button>";

const ALL = [A, B];
const NONE: number[] = [];

describe("the late arrivals that leave the keyboard alone", () => {
  it.each([
    { name: "none, when nothing has it", active: document.body, held: NONE },
    { name: "none, when there is no active element", active: null, held: NONE },
    { name: "the others, when nothing has it and one was gone to", active: null, wentTo: A, held: [B] },
    { name: "none, when the one gone to is not among them", active: null, wentTo: LOCAL, held: NONE },
    { name: "the others, when one is enlarged, whichever was gone to", active: null, wentTo: A, zoomedUid: B, held: [A] },
    { name: "all, when nothing has it and a local one is enlarged", active: null, zoomedUid: LOCAL, held: ALL },
    { name: "all, when a terminal has it", active: inTile(LOCAL, TERMINAL), held: ALL },
    { name: "all, when a terminal has it, whichever was gone to", active: inTile(LOCAL, TERMINAL), wentTo: A, held: ALL },
    { name: "all, when a field has it", active: put(FIELD), wentTo: A, held: ALL },
    { name: "all, when a field has it and one is enlarged", active: put(FIELD), zoomedUid: A, held: ALL },
    { name: "all, when a message box of another cell has it and one is enlarged", active: inTile(LOCAL, FIELD), zoomedUid: A, held: ALL },
    { name: "all, when the enlarged terminal has it", active: inTile(LOCAL, TERMINAL), zoomedUid: LOCAL, held: ALL },
    { name: "the others, when the terminal that has it is behind the enlarged one", active: inTile(LOCAL, TERMINAL), zoomedUid: A, held: [B] },
    { name: "all, when that terminal is shown by a collection", active: inTile(LOCAL, TERMINAL), zoomedUid: A, othersOffScreen: false, held: ALL },
    { name: "all, when a terminal outside the grid has it", active: put(TERMINAL), zoomedUid: A, held: ALL },
    { name: "none, on a button outside the cells", active: put(BUTTON), held: NONE },
    { name: "the others, on the button of one that waits", active: inTile(A, BUTTON), zoomedUid: A, held: [B] },
    { name: "all, on the button of another cell", active: inTile(LOCAL, BUTTON), held: ALL },
    { name: "all, on the button of a dialog", active: put(`<div role="dialog">${BUTTON}</div>`), held: ALL },
  ])("$name", ({ active, zoomedUid = null, othersOffScreen = true, wentTo = null, held }) => {
    expect(heldLateArrivals(ALL, { active, zoomedUid, othersOffScreen }, wentTo)).toEqual(held);
  });
});

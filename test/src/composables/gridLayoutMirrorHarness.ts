// What the specs of gridLayoutMirror.ts share. The module keeps its state at module level, so each
// test loads a fresh copy; each spec keeps its own fetch double and its own vi.mock calls.
import { vi } from "vitest";

export const A = "11111111-1111-4111-8111-111111111111";
export const B = "22222222-2222-4222-8222-222222222222";
export const DEBOUNCE_MS = 1000;

/** A stored `grid_v2` value holding `cells`, as a tab writes it. */
export const stored = (cells: Array<{ id?: string; session: string | null; cwd: string | null; parked?: boolean; openedAt?: number }>): string =>
  JSON.stringify({ cells: cells.map((cell, uid) => ({ uid, ...cell })), expanded: null, page: 0, nextUid: cells.length, sortMode: "manual" });

// Each fresh copy of the module adds its own window listeners; the previous copy's are taken off, or
// an event in one test would be answered by every copy loaded before it.
const WINDOW_EVENTS = ["pagehide", "storage"];
const loadedListeners: Array<[string, EventListenerOrEventListenerObject]> = [];
export const loadMirror = async () => {
  loadedListeners.splice(0).forEach(([type, listener]) => window.removeEventListener(type, listener));
  const add = vi.spyOn(window, "addEventListener");
  vi.resetModules();
  const mirror = await import("../../../src/composables/gridLayoutMirror");
  add.mock.calls.filter(([type]) => WINDOW_EVENTS.includes(type)).forEach(([type, listener]) => loadedListeners.push([type, listener]));
  add.mockRestore();
  return mirror;
};

/** A full disk for any layout that would hold `session`: other writes still land. */
export const refuseLayoutsHolding = (session: string) => {
  const realSetItem = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
    if (key === "grid_v2" && value.includes(session)) throw new Error("QuotaExceededError");
    realSetItem.call(this, key, value);
  });
};

const sessionOf = (cell: unknown): unknown => (typeof cell === "object" && cell !== null && "session" in cell ? cell.session : null);
const cellsOf = (layout: unknown): unknown[] => {
  const cells: unknown = typeof layout === "object" && layout !== null && "cells" in layout ? layout.cells : [];
  return Array.isArray(cells) ? cells : [];
};

/** The running sessions of a sent `{ layout }` body, in order. */
export const sessionsSent = (body: unknown): unknown[] =>
  cellsOf(typeof body === "object" && body !== null && "layout" in body ? body.layout : null)
    .map(sessionOf)
    .filter(Boolean);

/** The sessions of the layout the browser holds, in order. */
export const storedSessions = (): unknown[] => cellsOf(JSON.parse(localStorage.getItem("grid_v2") ?? "{}")).map(sessionOf);

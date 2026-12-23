// An example chosen in a place of the office, which the user leaves while the documents are being read (#4268).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { effectScope, ref, type EffectScope } from "vue";
import type { GridState } from "../../../src/components/gridTabs";
import { heldChatDraft } from "../../../src/composables/chatDrafts";
import { bindOfficeGrid } from "../../../src/composables/officeChats";
import { startOfficeRequest } from "../../../src/composables/officeDocuments";

const WORKSPACE = "/home/me/mulmoclaude";
const grid = (): GridState => ({ cells: [{ uid: 1, id: "c1", session: "s1", cwd: WORKSPACE }], nextUid: 2, page: 0, expanded: 1, sortMode: "manual" });
let scope: EffectScope;
let answer: (response: Response) => void;

beforeEach(() => {
  scope = effectScope();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))),
  );
});
afterEach(() => {
  scope.stop();
  vi.unstubAllGlobals();
});

it.each([
  { leaves: true, outcome: "dropped", cells: 1 },
  { leaves: false, outcome: "ready", cells: 2 },
])("asks whether it is still wanted once the documents are read: $outcome", async ({ leaves, outcome, cells }) => {
  const state = ref(grid());
  scope.run(() => bindOfficeGrid(state, ref(WORKSPACE), () => undefined));
  let wanted = true;
  const starting = startOfficeRequest("Make a collection.", () => wanted);
  await flushPromises();
  wanted = !leaves;
  answer(new Response("", { status: 500 }));
  expect(await starting).toBe(outcome);
  expect(state.value.cells).toHaveLength(cells);
  expect(heldChatDraft("s1")).toBe("");
});

// A cockpit roster row for a grid spec: every field at its quiet default, with the ones a test is
// about passed in.
import type { CockpitRow } from "../../../src/components/TerminalGrid.vue";

export const rosterRow = (uid: number, over: Partial<CockpitRow> = {}): CockpitRow => ({
  uid,
  cwd: "/work",
  agent: "claude",
  status: "idle",
  inBackground: false,
  memo: null,
  peerName: null,
  summary: null,
  prompt: null,
  response: null,
  fallback: null,
  name: null,
  title: "",
  phase: "none",
  workPhase: null,
  project: null,
  collection: null,
  headerColor: null,
  headerTextColor: null,
  iconUrl: null,
  parked: false,
  parkable: true,
  markable: true,
  ...over,
});

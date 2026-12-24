// What was entered in a screen is remembered by the element App.vue puts beside the grid (leavingScreen.ts).
import { flushPromises, shallowMount } from "@vue/test-utils";
import { expect, it, vi } from "vitest";
import App from "../../../src/App.vue";

const SCREENS = [
  "CollectionsBrowseOverlay",
  "AccountingOverlay",
  "WikiBrowseOverlay",
  "GithubOverlay",
  "GithubBoardOverlay",
  "RepoInsightsOverlay",
  "RoomsOverlay",
  "BlueprintsOverlay",
  "SkillsOverlay",
  "LibraryOverlay",
  "ProcessesOverlay",
  "UsageOverlay",
  "AutomationsOverlay",
  "OverviewOverlay",
  "FilesOverlay",
  "OfficeDocumentsPlace",
];

it("every screen is beside the grid, with nothing around it", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}")),
  );
  const app = shallowMount(App);
  await flushPromises();
  const root = app.findComponent({ name: "GridView" }).element.parentElement;
  expect(root?.hasAttribute("data-v-app")).toBe(true);
  SCREENS.forEach((name) => expect(app.findComponent({ name }).element.parentElement, name).toBe(root));
  expect(app.findComponent({ name: "LaunchedBehindNotice" }).exists()).toBe(true);
  app.unmount();
  vi.unstubAllGlobals();
});

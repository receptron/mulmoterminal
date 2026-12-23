// The grid under a full-screen view (#4240): it is inert, except for what goes to a terminal from there.
import { beforeEach, expect, it } from "vitest";
import { flushPromises, shallowMount } from "@vue/test-utils";
import TerminalGrid from "../../../src/components/TerminalGrid.vue";
import { router } from "../../../src/router";
import { openSessionInGrid } from "../../../src/composables/gridSessionJump";
import { openTerminalAt, registerNewTerminalHandler } from "../../../src/composables/useNewTerminal";
import { placeSpawnedChat, registerSpawnedChatHandler } from "../../../src/composables/useSpawnedChat";

const mountGrid = () =>
  shallowMount(TerminalGrid, {
    props: {
      cells: [],
      expandedUid: null,
      listRows: [],
      defaultCwd: "/w",
      presets: [],
      launchers: [],
      home: "/w",
      openSessionIds: [],
      openCwds: [],
      listMode: true,
    },
  });
const isInert = (grid: ReturnType<typeof mountGrid>): boolean => grid.get(".stage").element.hasAttribute("inert");
const chat = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", agent: "claude", draft: false } as const;

beforeEach(async () => {
  await router.push("/github/board");
});

it.each([
  ["a new terminal", () => openTerminalAt("/w", null)],
  ["a session gone to", () => openSessionInGrid(chat.id)],
  ["a chat just started", () => placeSpawnedChat(chat)],
])("opens at once for %s", async (_what, go) => {
  const stops = [registerNewTerminalHandler(() => undefined), registerSpawnedChatHandler(() => true)];
  const grid = mountGrid();
  expect(isInert(grid)).toBe(true);
  go();
  expect(isInert(grid)).toBe(false);
  await flushPromises();
  expect(router.currentRoute.value.name).toBe("terminals");
  expect(isInert(grid)).toBe(false);
  stops.forEach((stop) => stop());
});

it("stays inert for a chat that is placed behind the view", async () => {
  const stop = registerSpawnedChatHandler(() => true);
  const grid = mountGrid();
  placeSpawnedChat({ ...chat, behind: true }, { reveal: false });
  await flushPromises();
  expect(isInert(grid)).toBe(true);
  stop();
});

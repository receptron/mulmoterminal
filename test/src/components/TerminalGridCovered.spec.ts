// The grid under a full-screen view (#4240): it is inert, except for what goes to a terminal from there.
import { beforeEach, expect, it, vi } from "vitest";
import { defineComponent, h, onMounted, ref } from "vue";
import { flushPromises, mount, shallowMount } from "@vue/test-utils";
import TerminalGrid from "../../../src/components/TerminalGrid.vue";
import { router } from "../../../src/router";
import { gridSessionJump, openSessionInGrid, useGridSessionJump } from "../../../src/composables/gridSessionJump";
import { paletteTerminals } from "../../../src/composables/commandPalette";
import { usePaletteTerminals } from "../../../src/composables/usePaletteTerminals";
import { claimCollectionTerminal, releaseCollectionTerminal } from "../../../src/composables/collectionTerminalClaim";
import { resetConfiguredRemoteHosts } from "../../../src/composables/configuredRemoteHosts";
import { goToGrid } from "../../../src/composables/gridCover";
import { attachMayTakeFocus } from "../../../src/composables/sortEntrantFocus";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import * as conn from "../../../src/composables/useTerminalConnections";
import { rosterRow } from "./rosterRow";
import type { Cell, GridState } from "../../../src/components/gridTabs";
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
const cellOf = (uid: number, session: string): Cell => ({ uid, id: `c${uid}`, session, cwd: "/w" });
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

it("is open by the time the palette and the board move the keyboard", async () => {
  const grid = mountGrid();
  const openAtJump: boolean[] = [];
  const jumpToTerminal = vi.fn(() => void openAtJump.push(!isInert(grid)));
  const row = { uid: 1, cwd: "/w", agent: null, memo: null, summary: null };
  const jumps = { jumpToTerminal, currentUid: () => null, currentCell: () => null };
  const sources = { presets: ref([]), defaultCwd: ref("/w"), full: () => false, openSessionIds: ref([]), openKeys: ref([]) };
  const Jumps = defineComponent(() => {
    usePaletteTerminals(() => [row], ref("/w"), jumps, sources);
    useGridSessionJump(ref<GridState>({ cells: [cellOf(1, chat.id)], expanded: null, page: 0, nextUid: 2, sortMode: "manual" }), jumpToTerminal);
    return () => null;
  });
  const jumpers = mount(Jumps);
  paletteTerminals.value?.goTo(1);
  await flushPromises();
  await router.push("/github/board");
  gridSessionJump.value?.goTo(chat.id);
  await flushPromises();
  expect(openAtJump).toEqual([true, true]);
  jumpers.unmount();
});

it.each([
  ["closing the collection", () => router.push("/terminals")],
  ["going to another terminal", () => goToGrid("/terminals")],
])("a chat back from beside a collection does not take the keyboard on %s", async (_what, comeBack) => {
  const mayTake: boolean[] = [];
  const TerminalCell = defineComponent(() => {
    const el = ref<HTMLElement | null>(null);
    onMounted(() => el.value && mayTake.push(attachMayTakeFocus(el.value)));
    return () => h("div", { ref: el });
  });
  const cells = [cellOf(1, "one"), cellOf(2, chat.id)];
  const pane = document.body.appendChild(document.createElement("div"));
  const grid = mount(TerminalGrid, {
    attachTo: document.body,
    props: {
      cells,
      expandedUid: null,
      listRows: [rosterRow(1), rosterRow(2)],
      defaultCwd: "/w",
      presets: [],
      launchers: [],
      home: "/w",
      openSessionIds: [],
      openCwds: [],
      listMode: true,
    },
    global: { stubs: { TerminalCell } },
  });
  claimCollectionTerminal(chat.id, pane);
  await flushPromises();
  expect(pane.childElementCount).toBe(1);
  mayTake.length = 0;
  const stop = router.afterEach(() => releaseCollectionTerminal(chat.id));
  await comeBack();
  await flushPromises();
  stop();
  expect(mayTake).toEqual([false]);
  grid.unmount();
  pane.remove();
});

it("gives the keyboard to the enlarged cell's own terminal", async () => {
  const focus = vi.spyOn(conn, "focus").mockImplementation(() => undefined);
  const cell = cellOf(1, chat.id);
  const grid = shallowMount(TerminalGrid, {
    props: {
      cells: [cell],
      expandedUid: 1,
      listRows: [rosterRow(1)],
      defaultCwd: "/w",
      presets: [],
      launchers: [],
      home: "/w",
      openSessionIds: [],
      openCwds: [],
      listMode: true,
    },
  });
  await router.push("/terminals");
  await flushPromises();
  expect(focus).toHaveBeenCalledWith(cellSlotKey(cell.id));
  focus.mockRestore();
  grid.unmount();
});

it.each([
  { gone: "a remote cell its host has not answered for", goneTo: 2, keeps: false },
  { gone: "a cell of this machine", goneTo: 1, keeps: true },
])("gives the keyboard back to the terminal that had it, or not, after going to $gone", async ({ goneTo, keeps }) => {
  resetConfiguredRemoteHosts();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise<Response>(() => undefined)),
  );
  await router.push("/terminals");
  const TerminalCell = defineComponent(() => () => h("textarea", { class: "xterm-helper-textarea" }));
  const grid = mount(TerminalGrid, {
    attachTo: document.body,
    props: {
      cells: [cellOf(1, "one"), { ...cellOf(2, "two"), remoteHost: "far" }],
      expandedUid: null,
      listRows: [rosterRow(1), rosterRow(2)],
      defaultCwd: "/w",
      presets: [],
      launchers: [],
      home: "/w",
      openSessionIds: [],
      openCwds: [],
      listMode: true,
      goneTo,
    },
    global: { stubs: { TerminalCell } },
  });
  const before = grid.get<HTMLElement>("textarea").element;
  before.focus();
  await router.push("/github/board");
  await goToGrid("/terminals");
  await flushPromises();
  expect(document.activeElement === before).toBe(keeps);
  grid.unmount();
  vi.unstubAllGlobals();
});

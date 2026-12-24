// #4275. Every edit of a settings list sends the whole list, so an answer to an earlier edit must not
// take the later ones off the screen: the next edit would be built without them, and save that.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises, type DOMWrapper } from "@vue/test-utils";
import { noteConfigAdopted } from "../../../../src/composables/configAdopted";
import AppSettingsModal from "../../../../src/components/AppSettingsModal.vue";
import { useAppConfig } from "../../../../src/composables/useAppConfig";
import { en } from "../../../../src/i18n/en";

noteConfigAdopted();

let sent: Record<string, unknown>[] = [];
let held: ((refused?: boolean) => void)[] = [];
let reads: ((config: Record<string, unknown>) => void)[] = [];
const { loadConfig, prRepos, launchers, quickCommands, userMcpServers, gitlabHosts } = useAppConfig();

beforeEach(() => {
  sent = [];
  held = [];
  reads = [];
  [prRepos, launchers, quickCommands, userMcpServers, gitlabHosts].forEach((list) => (list.value = []));
  vi.stubGlobal(
    "fetch",
    vi.fn((url: unknown, init?: RequestInit) => {
      if (url !== "/api/config") return Promise.resolve(new Response("{}"));
      if (init?.method !== "POST") return new Promise<Response>((resolve) => reads.push((config) => resolve(new Response(JSON.stringify(config)))));
      const body: Record<string, unknown> = JSON.parse(String(init.body));
      sent.push(body);
      return new Promise<Response>((resolve) => {
        held.push((refused = false) =>
          resolve(refused ? new Response(JSON.stringify({ error: "x", code: "busy" }), { status: 503 }) : new Response(JSON.stringify(body))),
        );
      });
    }),
  );
});

const LISTS: { tab: string; field: string; typed: (name: string) => string[]; entry: (name: string) => unknown }[] = [
  { tab: "prRepos", field: "prRepos", typed: (n) => [`o/${n}`], entry: (n) => `o/${n}` },
  { tab: "launchers", field: "launchers", typed: (n) => [n, "run"], entry: (n) => ({ label: n, command: "run" }) },
  { tab: "quickCommands", field: "quickCommands", typed: (n) => [n, "go"], entry: (n) => ({ label: n, text: "go" }) },
  { tab: "mcp", field: "userMcpServers", typed: (n) => [n, "http://localhost:4000"], entry: (n) => ({ id: n, url: "http://localhost:4000" }) },
  { tab: "github", field: "gitlabHosts", typed: (n) => [`${n}.example.com`], entry: (n) => `${n}.example.com` },
];

describe.each(LISTS)("the $field list, edited again before the first save answers", ({ tab, field, typed, entry }) => {
  const open = async () => {
    const w = mount(AppSettingsModal);
    await w.find(`[data-testid="settings-tab-${tab}"]`).trigger("click");
    const pane = w.find(`[data-testid="settings-pane-${tab}"]`);
    const rows = () => pane.findAll("li").length;
    const add = async (name: string) => {
      const fields: DOMWrapper<HTMLInputElement>[] = pane.findAll<HTMLInputElement>("input[type=text]");
      for (const [i, value] of typed(name).entries()) await fields[i].setValue(value);
      await pane
        .findAll("button")
        .filter((b) => b.text() === en.settings.common.add)[0]
        .trigger("click");
      await flushPromises();
    };
    const removeFirst = async () => {
      await pane.find("li button").trigger("click");
      await flushPromises();
    };
    return { w, rows, add, removeFirst };
  };
  const answer = async (index: number, refused = false) => {
    held[index](refused);
    await flushPromises();
  };
  const listsSent = () => sent.map((body) => body[field]);

  it("keeps every entry, on the screen and in what is saved", async () => {
    const { w, rows, add } = await open();
    await add("a");
    await add("b");
    expect(rows()).toBe(2);
    await answer(0);
    expect(rows()).toBe(2);
    await add("c");
    expect(rows()).toBe(3);
    await answer(1);
    expect(rows()).toBe(3);
    await answer(2);
    expect(rows()).toBe(3);
    expect(listsSent()).toEqual([[entry("a")], [entry("a"), entry("b")], [entry("a"), entry("b"), entry("c")]]);
    w.unmount();
  });

  it("does not bring back an entry removed meanwhile", async () => {
    const { w, rows, add, removeFirst } = await open();
    await add("a");
    await removeFirst();
    await answer(0);
    expect(rows()).toBe(0);
    await answer(1);
    expect(rows()).toBe(0);
    expect(listsSent()).toEqual([[entry("a")], []]);
    w.unmount();
  });

  it("goes back to what is saved when the last one is refused, and says why", async () => {
    const { w, rows, add } = await open();
    await add("a");
    await add("b");
    await answer(0);
    await answer(1, true);
    expect(rows()).toBe(1);
    expect(w.find('[data-testid="settings-save-failed"]').exists()).toBe(true);
    await add("c");
    expect(listsSent().at(-1)).toEqual([entry("a"), entry("c")]);
    await answer(2);
    w.unmount();
  });

  it("does not go back to a config read that started before a save it was answered after", async () => {
    const { w, rows, add } = await open();
    void loadConfig();
    await flushPromises();
    await add("a");
    await add("b");
    await answer(0);
    reads[0]({ [field]: [] });
    await flushPromises();
    await answer(1, true);
    expect(rows()).toBe(1);
    await add("c");
    expect(listsSent().at(-1)).toEqual([entry("a"), entry("c")]);
    await answer(2);
    w.unmount();
  });

  it("takes a config read when no save was answered during it", async () => {
    const { w, rows } = await open();
    void loadConfig();
    await flushPromises();
    reads[0]({ [field]: [entry("a"), entry("b")] });
    await flushPromises();
    expect(rows()).toBe(2);
    w.unmount();
  });
});

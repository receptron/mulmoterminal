// #4273. The server keeps a list only up to its limits, so the form refuses what would be cut and says
// why. That the two agree is test/server/config/settings-list-limits.spec.ts.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import LaunchersSection from "../../../../src/components/settings/LaunchersSection.vue";
import QuickCommandsSection from "../../../../src/components/settings/QuickCommandsSection.vue";
import McpServersSection from "../../../../src/components/settings/McpServersSection.vue";
import GitHubSection from "../../../../src/components/settings/GitHubSection.vue";
import { useAppConfig } from "../../../../src/composables/useAppConfig";
import { postConfigField } from "../../../../src/composables/postConfigField";
import { en } from "../../../../src/i18n/en";

vi.mock("../../../../src/composables/postConfigField", () => ({
  postConfigField: vi.fn(async (_field: string, value: unknown) => ({ ok: true, value })),
}));

interface ListCase {
  name: string;
  /** Mounts the section over a list of `count` entries; `sent` answers the lists it asked to save. */
  open: (count: number) => Promise<{ w: VueWrapper; sent: () => unknown[] }>;
  max: number;
  valid: string[];
  /** What `valid` is stored as. */
  entry: unknown;
  /** Per field: its limit, and the words that name it. */
  lengths: { field: number; over: "label" | "command" | "text"; max: number }[];
}

const listOf = <T>(count: number, entry: (i: number) => T): T[] => Array.from({ length: count }, (_, i) => entry(i));
const textFields = (w: VueWrapper) => w.findAll<HTMLInputElement>("input[type=text]");
const addButton = (w: VueWrapper) => w.findAll("button").filter((b) => b.text() === en.settings.common.add)[0];
const note = (w: VueWrapper): string | null => {
  const found = w.find('[data-testid="list-limit"]');
  return found.exists() ? found.text() : null;
};
const words = (over: "full" | "label" | "command" | "text", max: number): string => en.settings.common.limits[over].replace("{max}", String(max));

const withField = (values: string[], field: number, value: string): string[] => values.map((v, i) => (i === field ? value : v));

async function fill(w: VueWrapper, values: string[]) {
  for (const [i, value] of values.entries()) await textFields(w)[i].setValue(value);
}

const CASES: ListCase[] = [
  {
    name: "launchers",
    open: async (count) => {
      const w = mount(LaunchersSection, { props: { launchers: listOf(count, (i) => ({ label: `L${i}`, command: `c${i}` })) } });
      return { w, sent: () => (w.emitted("update-launchers") ?? []).map(([list]) => list) };
    },
    max: 20,
    valid: ["Dev", "yarn dev"],
    entry: { label: "Dev", command: "yarn dev" },
    lengths: [
      { field: 0, over: "label", max: 40 },
      { field: 1, over: "command", max: 500 },
    ],
  },
  {
    name: "phone quick commands",
    open: async (count) => {
      const w = mount(QuickCommandsSection, { props: { quickCommands: listOf(count, (i) => ({ label: `Q${i}`, text: `t${i}` })) } });
      return { w, sent: () => (w.emitted("update-quick-commands") ?? []).map(([list]) => list) };
    },
    max: 20,
    valid: ["PR", "PR作って"],
    entry: { label: "PR", text: "PR作って" },
    lengths: [
      { field: 0, over: "label", max: 24 },
      { field: 1, over: "text", max: 500 },
    ],
  },
  {
    name: "MCP servers",
    open: async (count) => {
      const w = mount(McpServersSection, { props: { userMcpServers: listOf(count, (i) => ({ id: `m${i}`, url: `http://localhost:${3000 + i}` })) } });
      return { w, sent: () => (w.emitted("update-user-mcp") ?? []).map(([list]) => list) };
    },
    max: 20,
    valid: ["mine", "http://localhost:4000/mcp"],
    entry: { id: "mine", url: "http://localhost:4000/mcp" },
    lengths: [],
  },
  {
    name: "GitLab hosts",
    open: async (count) => {
      await useAppConfig().saveGitlabHosts(listOf(count, (i) => `gitlab${i}.example.com`));
      vi.mocked(postConfigField).mockClear();
      const w = mount(GitHubSection);
      return { w, sent: () => vi.mocked(postConfigField).mock.calls.map(([, list]) => list) };
    },
    max: 20,
    valid: ["https://gitlab.mine.example.com/"],
    entry: "gitlab.mine.example.com",
    lengths: [],
  },
];

beforeEach(() => {
  vi.mocked(postConfigField).mockClear();
});

describe.each(CASES)("the $name list", ({ open, max, valid, entry, lengths }) => {
  it("takes the last entry there is room for, as typed", async () => {
    const { w, sent } = await open(max - 1);
    expect(note(w)).toBeNull();
    expect(w.findAll('[role="status"]')).toHaveLength(1);
    await fill(w, valid);
    expect(addButton(w).attributes("disabled")).toBeUndefined();
    await addButton(w).trigger("click");
    await flushPromises();
    expect(sent()).toHaveLength(1);
    const [list] = sent();
    expect(list).toHaveLength(max);
    expect(list).toContainEqual(entry);
    expect(note(w)).toBe(words("full", max));
  });

  it("refuses one more, says why before anything is typed, and keeps what was typed", async () => {
    const { w, sent } = await open(max);
    expect(note(w)).toBe(words("full", max));
    await fill(w, valid);
    expect(addButton(w).attributes("disabled")).toBeDefined();
    for (const field of textFields(w)) await field.trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(sent()).toEqual([]);
    expect(textFields(w).map((field) => field.element.value)).toEqual(valid);
  });

  it("takes an entry again once one is removed", async () => {
    const { w, sent } = await open(max);
    await fill(w, valid);
    await w.findAll("li button")[0].trigger("click");
    await flushPromises();
    expect(note(w)).toBeNull();
    await addButton(w).trigger("click");
    await flushPromises();
    expect(sent()).toHaveLength(2);
    expect(sent()[1]).toHaveLength(max);
  });

  it.each(lengths)("refuses a $over past its length, and takes one that just fits", async ({ field, over, max: longest }) => {
    const { w, sent } = await open(0);
    // Spaces around it are trimmed before it is stored, so they do not count.
    await fill(w, withField(valid, field, ` ${"x".repeat(longest + 1)} `));
    expect(note(w)).toBe(words(over, longest));
    expect(addButton(w).attributes("disabled")).toBeDefined();
    await textFields(w)[field].trigger("keydown", { key: "Enter" });
    expect(sent()).toEqual([]);

    await fill(w, withField(valid, field, ` ${"x".repeat(longest)} `));
    expect(note(w)).toBeNull();
    await addButton(w).trigger("click");
    await flushPromises();
    expect(sent()).toEqual([[expect.objectContaining({ [over]: "x".repeat(longest) })]]);
  });
});
